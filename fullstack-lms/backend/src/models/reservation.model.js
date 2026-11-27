import { pool, query } from '../db/pool.js';

const RESERVATION_SELECT = `r.id, r.book_id, r.member_id, r.position, r.status, r.reserved_at,
  r.notified_at, r.expires_at, r.reserved_copy_id, r.fulfilled_loan_id, r.cancelled_at,
  u.name AS member_name, u.email AS member_email, m.membership_no,
  b.title AS book_title, b.author AS book_author, b.isbn AS book_isbn`;

const RESERVATION_JOINS = `FROM reservations r
  JOIN members m ON m.id = r.member_id
  JOIN users u ON u.id = m.user_id
  JOIN books b ON b.id = r.book_id`;

export async function listReservations(filters = {}, pagination = { limit: 20, offset: 0 }, memberId = null) {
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
  if (filters.book_id) {
    where.push('r.book_id = ?');
    params.push(filters.book_id);
  }
  if (filters.q) {
    where.push('(b.title LIKE ? OR b.author LIKE ? OR u.name LIKE ? OR m.membership_no LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return query(
    `SELECT ${RESERVATION_SELECT} ${RESERVATION_JOINS} ${clause}
      ORDER BY r.reserved_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${RESERVATION_SELECT} ${RESERVATION_JOINS} WHERE r.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function findByMember(memberId) {
  return query(
    `SELECT ${RESERVATION_SELECT} ${RESERVATION_JOINS}
      WHERE r.member_id = ? ORDER BY r.reserved_at DESC LIMIT 200`,
    [memberId]
  );
}

export function activeForMemberBook(memberId, bookId, connection = pool) {
  return connection.execute(
    `SELECT id, status, position FROM reservations
      WHERE member_id = ? AND book_id = ? AND status IN ('pending', 'ready')
      ORDER BY id DESC LIMIT 1`,
    [memberId, bookId]
  ).then(([rows]) => rows[0] || null);
}

export async function nextPosition(bookId, connection) {
  const [rows] = await connection.execute(
    `SELECT COALESCE(MAX(position), 0) + 1 AS position
       FROM reservations
      WHERE book_id = ? AND status IN ('pending', 'ready')`,
    [bookId]
  );
  return Number(rows[0]?.position || 1);
}

export async function create(connection, { bookId, memberId, position }) {
  const [result] = await connection.execute(
    `INSERT INTO reservations (book_id, member_id, position, status)
     VALUES (?, ?, ?, 'pending')`,
    [bookId, memberId, position]
  );
  return result.insertId;
}

export async function setStatus(connection, id, status, extra = {}) {
  const fields = ['status'];
  const values = [status];
  if (extra.notifiedAt !== undefined) {
    fields.push('notified_at = ?');
    values.push(extra.notifiedAt);
  }
  if (extra.expiresAt !== undefined) {
    fields.push('expires_at = ?');
    values.push(extra.expiresAt);
  }
  if (extra.cancelledAt !== undefined) {
    fields.push('cancelled_at = ?');
    values.push(extra.cancelledAt);
  }
  if (extra.reservedCopyId !== undefined) {
    fields.push('reserved_copy_id = ?');
    values.push(extra.reservedCopyId);
  }
  if (extra.fulfilledLoanId !== undefined) {
    fields.push('fulfilled_loan_id = ?');
    values.push(extra.fulfilledLoanId);
  }
  const setSql = fields.map((field) => (field.includes('=') ? field : `${field} = ?`)).join(', ');
  const [result] = await connection.execute(`UPDATE reservations SET ${setSql} WHERE id = ?`, [...values, id]);
  return result.affectedRows > 0;
}

export function pendingForBook(bookId, connection = pool) {
  return connection.execute(
    `SELECT id, member_id, position FROM reservations
      WHERE book_id = ? AND status = 'pending'
      ORDER BY position ASC, id ASC LIMIT 1`,
    [bookId]
  ).then(([rows]) => rows[0] || null);
}

export function firstPending(bookId, connection = pool) {
  return connection.execute(
    `SELECT id, member_id, book_id, status, position
       FROM reservations
      WHERE book_id = ? AND status = 'pending'
      ORDER BY position ASC, id ASC LIMIT 1 FOR UPDATE`,
    [bookId]
  ).then(([rows]) => rows[0] || null);
}

export function expiredReady(connection = pool) {
  return connection.execute(
    `SELECT id, book_id FROM reservations
      WHERE status = 'ready' AND expires_at IS NOT NULL AND expires_at < NOW()`
  ).then(([rows]) => rows);
}

export async function compactQueue(bookId, connection) {
  await connection.execute(
    `UPDATE reservations r
       JOIN (
         SELECT id, ROW_NUMBER() OVER (ORDER BY position, id) AS new_position
           FROM reservations
          WHERE book_id = ? AND status IN ('pending', 'ready')
       ) q ON q.id = r.id
        SET r.position = q.new_position`,
    [bookId]
  );
}
