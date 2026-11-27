import { pool } from '../db/pool.js';

const COPY_SELECT = `bc.id, bc.book_id, bc.barcode, bc.status,
  b.title, b.author, b.isbn, b.available_copies, b.is_active`;

const MEMBER_SELECT = `m.id, m.user_id, m.membership_no, m.status AS member_status,
  u.name, u.email, u.status AS user_status`;

export function findCopyByBarcode(barcode, connection = pool) {
  return connection.execute(
    `SELECT ${COPY_SELECT} FROM book_copies bc
       JOIN books b ON b.id = bc.book_id
      WHERE bc.barcode = ? LIMIT 1`,
    [barcode]
  ).then(([rows]) => rows[0] || null);
}

export function findCopyById(copyId, connection = pool) {
  return connection.execute(
    `SELECT ${COPY_SELECT} FROM book_copies bc
       JOIN books b ON b.id = bc.book_id
      WHERE bc.id = ? LIMIT 1`,
    [copyId]
  ).then(([rows]) => rows[0] || null);
}

export function findMemberByMembershipNo(membershipNo, connection = pool) {
  return connection.execute(
    `SELECT ${MEMBER_SELECT} FROM members m
       JOIN users u ON u.id = m.user_id
      WHERE m.membership_no = ? LIMIT 1`,
    [membershipNo]
  ).then(([rows]) => rows[0] || null);
}

export function findMemberById(memberId, connection = pool) {
  return connection.execute(
    `SELECT ${MEMBER_SELECT} FROM members m
       JOIN users u ON u.id = m.user_id
      WHERE m.id = ? LIMIT 1`,
    [memberId]
  ).then(([rows]) => rows[0] || null);
}

export function findActiveLoan(memberId, bookId, copyId = null, connection = pool) {
  const copyClause = copyId ? ' AND l.copy_id = ?' : '';
  const params = copyId ? [memberId, bookId, copyId] : [memberId, bookId];
  return connection.execute(
    `SELECT l.id, l.member_id, l.book_id, l.copy_id, l.issued_at, l.due_at, l.status
       FROM loans l
      WHERE l.member_id = ? AND l.book_id = ? AND l.status = 'active'${copyClause}
      ORDER BY l.issued_at DESC, l.id DESC LIMIT 1`,
    params
  ).then(([rows]) => rows[0] || null);
}

export async function logScan(connection, {
  userId,
  payload,
  resolvedType = null,
  resolvedId = null,
  action = null,
  result = 'success'
}) {
  const [response] = await connection.execute(
    `INSERT INTO qr_scans (user_id, payload, resolved_type, resolved_id, action, result)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [userId, String(payload || '').slice(0, 500), resolvedType, resolvedId, action, result]
  );
  return Number(response.insertId);
}
