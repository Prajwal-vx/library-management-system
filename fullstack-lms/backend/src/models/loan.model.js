import { pool, query, queryOne } from '../db/pool.js';

const LOAN_SELECT = `l.id, l.member_id, l.book_id, l.copy_id, l.issued_at, l.due_at, l.returned_at,
  l.status, l.renewals_count, l.issued_by_user_id, l.return_condition, l.notes,
  m.membership_no, u.name AS member_name, u.email AS member_email,
  b.title AS book_title, b.author AS book_author, b.isbn AS book_isbn, bc.barcode`;

const LOAN_JOINS = `FROM loans l
  JOIN members m ON m.id = l.member_id
  JOIN users u ON u.id = m.user_id
  JOIN books b ON b.id = l.book_id
  JOIN book_copies bc ON bc.id = l.copy_id`;

export async function listLoans(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('l.status = ?');
    params.push(filters.status);
  }
  if (filters.member_id) {
    where.push('l.member_id = ?');
    params.push(filters.member_id);
  }
  if (filters.book_id) {
    where.push('l.book_id = ?');
    params.push(filters.book_id);
  }
  if (filters.overdue === true || filters.overdue === 'true' || filters.overdue === '1') {
    where.push("l.status = 'active' AND l.due_at < NOW()");
  }
  if (filters.q) {
    where.push('(u.name LIKE ? OR u.email LIKE ? OR m.membership_no LIKE ? OR b.title LIKE ? OR bc.barcode LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return query(
    `SELECT ${LOAN_SELECT} ${LOAN_JOINS} ${clause}
      ORDER BY l.issued_at DESC, l.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countLoans(filters = {}) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('l.status = ?');
    params.push(filters.status);
  }
  if (filters.member_id) {
    where.push('l.member_id = ?');
    params.push(filters.member_id);
  }
  if (filters.book_id) {
    where.push('l.book_id = ?');
    params.push(filters.book_id);
  }
  if (filters.overdue === true || filters.overdue === 'true' || filters.overdue === '1') {
    where.push("l.status = 'active' AND l.due_at < NOW()");
  }
  if (filters.q) {
    where.push('(u.name LIKE ? OR u.email LIKE ? OR m.membership_no LIKE ? OR b.title LIKE ? OR bc.barcode LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const row = await queryOne(`SELECT COUNT(*) AS total ${LOAN_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${LOAN_SELECT} ${LOAN_JOINS} WHERE l.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function findByMember(memberId, status = null) {
  const clause = status ? 'AND l.status = ?' : '';
  const params = status ? [memberId, status] : [memberId];
  return query(
    `SELECT ${LOAN_SELECT} ${LOAN_JOINS} WHERE l.member_id = ? ${clause}
      ORDER BY l.issued_at DESC LIMIT 200`,
    params
  );
}

export function activeForMember(memberId, connection = pool) {
  return connection.execute(
    `SELECT id, book_id, copy_id, due_at FROM loans
      WHERE member_id = ? AND status = 'active' AND returned_at IS NULL`,
    [memberId]
  ).then(([rows]) => rows);
}

export async function countActiveForMember(memberId, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS total FROM loans
      WHERE member_id = ? AND status = 'active' AND returned_at IS NULL`,
    [memberId]
  );
  return Number(rows[0]?.total || 0);
}

export function recent(limit = 10) {
  return query(
    `SELECT ${LOAN_SELECT} ${LOAN_JOINS}
      ORDER BY l.issued_at DESC LIMIT ?`,
    [limit]
  );
}

export function overdue(limit = 20) {
  return query(
    `SELECT ${LOAN_SELECT} ${LOAN_JOINS}
      WHERE l.status = 'active' AND l.due_at < NOW()
      ORDER BY l.due_at ASC LIMIT ?`,
    [limit]
  );
}

export async function insertLoan(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO loans (member_id, book_id, copy_id, due_at, issued_by_user_id, notes)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [data.member_id, data.book_id, data.copy_id, data.due_at, data.issued_by_user_id, data.notes || null]
  );
  return result.insertId;
}

export async function markReturned(connection, id, { returnedAt, condition = 'good', notes = null }) {
  const [result] = await connection.execute(
    `UPDATE loans
        SET status = 'returned', returned_at = ?, return_condition = ?, notes = COALESCE(?, notes)
      WHERE id = ? AND status = 'active'`,
    [returnedAt, condition, notes, id]
  );
  return result.affectedRows > 0;
}

export async function markLost(connection, id, notes = null) {
  const [result] = await connection.execute(
    `UPDATE loans SET status = 'lost', notes = COALESCE(?, notes)
      WHERE id = ? AND status = 'active'`,
    [notes, id]
  );
  return result.affectedRows > 0;
}

export async function renewLoan(connection, id, dueAt, notes = null) {
  const [result] = await connection.execute(
    `UPDATE loans
        SET due_at = ?, renewals_count = renewals_count + 1, notes = COALESCE(?, notes)
      WHERE id = ? AND status = 'active' AND returned_at IS NULL`,
    [dueAt, notes, id]
  );
  return result.affectedRows > 0;
}
