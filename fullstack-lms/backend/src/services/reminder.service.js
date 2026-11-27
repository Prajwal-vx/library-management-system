import { pool, withTransaction } from '../db/pool.js';
import { addDays, toDbDateTime } from '../utils/dates.js';
import { conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { notifyUsers } from './notification.service.js';
import { renewLoan } from './loan.service.js';
import * as reservationModel from '../models/reservation.model.js';
import * as reminderModel from '../models/reminder.model.js';

const OFFSETS = [3, 1, 0];
const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);

function assertOwner(user, reminder) {
  if (isStaff(user)) return;
  if (!user?.member_id || Number(user.member_id) !== Number(reminder.member_id)) {
    throw forbidden('This reminder belongs to another member');
  }
}

export async function list({ filters, pagination, user }) {
  const memberId = isStaff(user) ? null : user.member_id || 0;
  const [rows, total] = await Promise.all([
    reminderModel.listReminders(filters, pagination, memberId),
    reminderModel.countReminders(filters, memberId)
  ]);
  return { rows, total };
}

export function due(pagination = { limit: 100, offset: 0 }) {
  return reminderModel.due(pool, Math.min(100, Number(pagination.limit) || 100));
}

export function generate({ userId, ip = null }) {
  return withTransaction(async (connection) => {
    const loans = await reminderModel.activeLoans(connection);
    let created = 0;

    for (const loan of loans) {
      for (const offset of OFFSETS) {
        const scheduledFor = toDbDateTime(addDays(loan.due_at, -offset));
        const inserted = await reminderModel.createIfMissing(connection, {
          loanId: loan.id,
          memberId: loan.member_id,
          offsetDays: offset,
          scheduledFor
        });
        if (inserted) created += 1;
      }
    }

    await logAudit({
      connection,
      userId,
      action: 'REMINDERS_GENERATED',
      entityType: 'reminder',
      details: { loans: loans.length, created },
      ip
    });
    return { created, loans: loans.length };
  });
}

export function sendReminder({ id, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM due_reminders WHERE id = ? FOR UPDATE', [id]);
    const reminder = await reminderModel.findById(id, connection);
    if (!reminder) throw notFound('Reminder not found');
    if (reminder.status !== 'pending') throw conflict('This reminder has already been processed');

    const sentAt = toDbDateTime(new Date());
    await reminderModel.markSent(connection, id, sentAt);
    const days = Number(reminder.offset_days);
    const body = days === 0
      ? `Your copy of "${reminder.book_title}" is due today.`
      : `Your copy of "${reminder.book_title}" is due in ${days} day${days === 1 ? '' : 's'}.`;

    await notifyUsers(connection, [reminder.member_user_id], {
      title: 'Book due soon',
      body,
      type: 'due_reminder',
      relatedEntityType: 'reminder',
      relatedEntityId: id
    });
    await logAudit({
      connection,
      userId,
      action: 'REMINDER_SENT',
      entityType: 'reminder',
      entityId: id,
      details: { loanId: reminder.loan_id, offsetDays: days },
      ip
    });
    return reminderModel.findById(id, connection);
  });
}

export function skipReminder({ id, user, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM due_reminders WHERE id = ? FOR UPDATE', [id]);
    const reminder = await reminderModel.findById(id, connection);
    if (!reminder) throw notFound('Reminder not found');
    assertOwner(user, reminder);

    await reminderModel.markSkipped(connection, id);
    await logAudit({
      connection,
      userId: user?.id || null,
      action: 'REMINDER_SKIPPED',
      entityType: 'reminder',
      entityId: id,
      details: { loanId: reminder.loan_id },
      ip
    });
    return reminderModel.findById(id, connection);
  });
}

export async function renewFromReminder({ id, user, ip = null }) {
  const reminder = await reminderModel.findById(id);
  if (!reminder) throw notFound('Reminder not found');
  assertOwner(user, reminder);

  const waiting = await reservationModel.pendingForBook(reminder.book_id);
  if (waiting) throw conflict('A member has reserved this book; renewal is not available');

  const loan = await renewLoan({
    loanId: reminder.loan_id,
    notes: 'Renewed from a due-date reminder',
    userId: user?.id || null,
    ip
  });

  await withTransaction(async (connection) => {
    await reminderModel.markSkipped(connection, id);
    await logAudit({
      connection,
      userId: user?.id || null,
      action: 'REMINDER_RENEWED',
      entityType: 'reminder',
      entityId: id,
      details: { loanId: reminder.loan_id, dueAt: loan.due_at },
      ip
    });
  });
  return loan;
}
