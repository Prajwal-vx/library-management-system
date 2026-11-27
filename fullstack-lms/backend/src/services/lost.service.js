import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { roundingMoney } from '../utils/dates.js';
import { getSettings } from './settings.service.js';
import { notifyUsers } from './notification.service.js';
import * as bookModel from '../models/book.model.js';
import * as fineModel from '../models/fine.model.js';
import * as loanModel from '../models/loan.model.js';
import * as lostModel from '../models/lost.model.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user.role);

export async function listReports(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const [rows, total] = await Promise.all([
    lostModel.listReports(filters, pagination),
    lostModel.countReports(filters)
  ]);
  return { rows, total };
}

export function mine(memberId) {
  return lostModel.findByMember(memberId);
}

export async function getReportForUser(id, user) {
  const report = await lostModel.findById(id);
  if (!report) throw notFound('Lost report not found');
  if (!isStaff(user) && Number(report.member_id) !== Number(user.member_id)) {
    throw notFound('Lost report not found');
  }
  return report;
}

export async function createReport({ loanId, copyId, reason, details, user, ip = null }) {
  return withTransaction(async (connection) => {
    const copy = await bookModel.findCopyById(copyId, connection);
    if (!copy) throw notFound('Copy not found');
    const book = await bookModel.findBookById(copy.book_id, connection);
    if (!book) throw notFound('Book not found');

    let memberId = user.member_id;
    if (loanId) {
      const loan = await loanModel.findById(loanId, connection);
      if (!loan) throw notFound('Loan not found');
      if (!isStaff(user) && Number(loan.member_id) !== Number(user.member_id)) {
        throw forbidden('This loan belongs to another member');
      }
      if (!['active', 'lost'].includes(loan.status)) {
        throw conflict('Only active or lost loans can be reported');
      }
      if (Number(loan.copy_id) !== Number(copyId)) {
        throw badRequest('That copy does not belong to this loan');
      }
      memberId = loan.member_id;
    }
    if (!memberId) throw badRequest('Member profile not found');

    if (['available', 'issued'].includes(copy.status)) {
      await bookModel.updateCopy(connection, copyId, { status: 'lost' });
    }

    const id = await lostModel.create(connection, {
      loan_id: loanId || null,
      copy_id: copyId,
      book_id: book.id,
      member_id: memberId,
      reported_by_user_id: user.id,
      reason,
      details
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'LOST_REPORT_CREATED',
      entityType: 'lost_report',
      entityId: id,
      details: { copyId, bookId: book.id, loanId: loanId || null, reason },
      ip
    });
    return lostModel.findById(id, connection);
  });
}

const RESOLUTION_STATUS = {
  replace: 'awaiting_replacement',
  pay_price: 'awaiting_payment',
  waive: 'waived'
};

export async function resolveReport({ id, resolution, notes, amount, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM lost_book_reports WHERE id = ? FOR UPDATE', [id]);
    const report = await lostModel.findById(id, connection);
    if (!report) throw notFound('Lost report not found');
    if (report.status !== 'reported') throw conflict('This report has already been resolved');

    const settings = await getSettings(connection);
    const [bookRows] = await connection.execute('SELECT price FROM books WHERE id = ? LIMIT 1', [report.book_id]);
    const supplied = amount === null || amount === undefined || amount === '' ? 0 : Number(amount);
    const fallback = Number(bookRows[0]?.price || 0) || Number(settings.loss_fine_amount || 0);
    const replacementCost = roundingMoney(supplied || fallback || 0);

    let fineId = report.fine_id || null;
    if (resolution === 'pay_price') {
      const [existing] = await connection.execute(
        `SELECT id, status FROM fines WHERE loan_id = ? AND reason = 'loss' LIMIT 1`,
        [report.loan_id]
      );
      if (existing.length) {
        fineId = existing[0].id;
        if (existing[0].status === 'unpaid') {
          await connection.execute(
            `UPDATE fines SET amount = ?, notes = COALESCE(?, notes) WHERE id = ?`,
            [replacementCost, notes || `Lost report #${id}`, fineId]
          );
        }
      } else {
        fineId = await fineModel.createFine(connection, {
          member_id: report.member_id,
          loan_id: report.loan_id || null,
          reason: 'loss',
          amount: replacementCost,
          status: 'unpaid',
          notes: notes || `Lost report #${id}`
        });
      }
    } else if (resolution === 'waive' && fineId) {
      await fineModel.waiveFine(connection, fineId, notes);
    }

    await lostModel.setResolution(connection, id, {
      status: RESOLUTION_STATUS[resolution],
      resolution,
      replacementCost,
      fineId,
      resolvedBy: userId
    });
    await notifyUsers(connection, [report.reported_by_user_id], {
      title: 'Lost book report updated',
      body: `Your report for "${report.book_title}" was marked ${RESOLUTION_STATUS[resolution]}.`,
      type: 'lost_report',
      relatedEntityType: 'lost_report',
      relatedEntityId: id
    });
    await logAudit({
      connection,
      userId,
      action: 'LOST_REPORT_RESOLUTION_SET',
      entityType: 'lost_report',
      entityId: id,
      details: { resolution, replacementCost, fineId },
      ip
    });
    return lostModel.findById(id, connection);
  });
}

export async function completeReport({ id, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM lost_book_reports WHERE id = ? FOR UPDATE', [id]);
    const report = await lostModel.findById(id, connection);
    if (!report) throw notFound('Lost report not found');
    if (!['awaiting_replacement', 'awaiting_payment'].includes(report.status)) {
      throw conflict('Only reports awaiting a replacement or payment can be completed');
    }

    if (report.status === 'awaiting_payment') {
      const fine = report.fine_id ? await fineModel.findById(report.fine_id, connection) : null;
      if (!fine || !['paid', 'waived'].includes(fine.status)) {
        throw conflict('The replacement fine must be paid or waived before completion');
      }
    }

    await bookModel.updateCopy(connection, report.copy_id, { status: 'available' });
    await lostModel.markResolved(connection, id, userId);
    await notifyUsers(connection, [report.reported_by_user_id], {
      title: 'Lost book report resolved',
      body: `The report for "${report.book_title}" has been marked resolved.`,
      type: 'lost_report',
      relatedEntityType: 'lost_report',
      relatedEntityId: id
    });
    await logAudit({
      connection,
      userId,
      action: 'LOST_REPORT_RESOLVED',
      entityType: 'lost_report',
      entityId: id,
      details: { copyId: report.copy_id, resolution: report.resolution },
      ip
    });
    return lostModel.findById(id, connection);
  });
}
