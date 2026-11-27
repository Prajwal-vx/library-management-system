import { pool, query, queryOne } from '../db/pool.js';

const REMINDER_SELECT = `r.id, r.loan_id, r.member_id, r.offset_days, r.scheduled_for,
  r.sent_at, r.status, r.channel, r.created_at,
  l.book_id, l.due_at, l.status AS loan_status, b.title AS book_title,
  u.name AS member_name, u.id AS member_user_id, m.membership_no`;

const REMINDER_JOINS = `FROM due_reminders r
  JOIN loans l ON l.id = r.loan_id
  JOIN books b ON b.id = l.book_id
  JOIN members m ON m.id = r.member_id
  JOIN users u ON u.id = m.user_id`;

export async function listReminders(filters = {}, pagination = { limit: 20, offset: 0 }, memberId = null) {
  const where = [];
  const params = [];
  if (memberId) {
    where.push('r.member_id = ?');
    params.push(memberId);
  }
  if (filters.status) {
    where.push('r.status = ?');
    params.push(filters.status);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return query(
    `SELECT ${REMINDER_SELECT} ${REMINDER_JOINS} ${clause}
      ORDER BY r.scheduled_for ASC, r.id ASC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countReminders(filters = {}, memberId = null) {
  const where = [];
  const params = [];
  if (memberId) {
    where.push('r.member_id = ?');
    params.push(memberId);
  }
  if (filters.status) {
    where.push('r.status = ?');
    params.push(filters.status);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const row = await queryOne(`SELECT COUNT(*) AS total ${REMINDER_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${REMINDER_SELECT} ${REMINDER_JOINS} WHERE r.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function activeLoans(connection = pool) {
  return connection.execute(
    `SELECT l.id, l.member_id, l.due_at, b.title AS book_title
       FROM loans l JOIN books b ON b.id = l.book_id
      WHERE l.status = 'active' AND l.returned_at IS NULL
      ORDER BY l.id ASC`
  ).then(([rows]) => rows);
}

export async function createIfMissing(connection, data) {
  const [result] = await connection.execute(
    `INSERT IGNORE INTO due_reminders (loan_id, member_id, offset_days, scheduled_for, channel)
      VALUES (?, ?, ?, ?, 'in_app')`,
    [data.loanId, data.memberId, data.offsetDays, data.scheduledFor]
  );
  return result.affectedRows > 0;
}

export async function markSent(connection, id, sentAt) {
  const [result] = await connection.execute(
    `UPDATE due_reminders SET status = 'sent', sent_at = ? WHERE id = ?`,
    [sentAt, id]
  );
  return result.affectedRows > 0;
}

export async function markSkipped(connection, id) {
  const [result] = await connection.execute(
    `UPDATE due_reminders SET status = 'skipped' WHERE id = ?`,
    [id]
  );
  return result.affectedRows > 0;
}

export function due(connection = pool, limit = 100) {
  return connection.execute(
    `SELECT ${REMINDER_SELECT} ${REMINDER_JOINS}
      WHERE r.status = 'pending' AND r.scheduled_for <= NOW()
      ORDER BY r.scheduled_for ASC, r.id ASC LIMIT ?`,
    [limit]
  ).then(([rows]) => rows);
}
