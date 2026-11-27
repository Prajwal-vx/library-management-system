import { randomBytes } from 'node:crypto';
import { pool, query, queryOne } from '../db/pool.js';

const MEMBER_SELECT = `m.id, m.membership_no, m.joined_at, m.membership_expires_at,
  m.status, m.trust_points, m.trust_tier, m.max_loans_override,
  m.created_at, m.updated_at, u.id AS user_id, u.name, u.email, u.student_id, u.phone,
  u.role, u.status AS user_status`;

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${MEMBER_SELECT} FROM members m JOIN users u ON u.id = m.user_id WHERE m.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function findByUserId(userId, connection = pool) {
  return connection.execute(
    `SELECT ${MEMBER_SELECT} FROM members m JOIN users u ON u.id = m.user_id WHERE m.user_id = ? LIMIT 1`,
    [userId]
  ).then(([rows]) => rows[0] || null);
}

export async function listMembers(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('m.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    where.push('(u.name LIKE ? OR u.email LIKE ? OR u.student_id LIKE ? OR m.membership_no LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return query(
    `SELECT ${MEMBER_SELECT} FROM members m JOIN users u ON u.id = m.user_id
     ${clause} ORDER BY m.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countMembers(filters = {}) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('m.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    where.push('(u.name LIKE ? OR u.email LIKE ? OR u.student_id LIKE ? OR m.membership_no LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const row = await queryOne(
    `SELECT COUNT(*) AS total FROM members m JOIN users u ON u.id = m.user_id ${clause}`,
    params
  );
  return Number(row?.total || 0);
}

export async function createMember(connection, { userId, maxLoansOverride = null }) {
  const tempNo = `TMP-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const [result] = await connection.execute(
    `INSERT INTO members (user_id, membership_no, max_loans_override)
     VALUES (?, ?, ?)`,
    [userId, tempNo, maxLoansOverride]
  );
  const membershipNo = `MBR-${new Date().getUTCFullYear()}-${String(result.insertId).padStart(6, '0')}`;
  const expires = new Date();
  expires.setUTCFullYear(expires.getUTCFullYear() + 1);
  await connection.execute(
    'UPDATE members SET membership_no = ?, membership_expires_at = ? WHERE id = ?',
    [membershipNo, expires.toISOString().slice(0, 10), result.insertId]
  );
  return findById(result.insertId, connection);
}

export async function updateMember(connection, id, data) {
  const entries = Object.entries(data).filter(([key]) =>
    ['status', 'max_loans_override', 'membership_expires_at', 'trust_points', 'trust_tier'].includes(key) && data[key] !== undefined
  );
  if (entries.length) {
    await connection.execute(
      `UPDATE members SET ${entries.map(([key]) => `${key} = ?`).join(', ')} WHERE id = ?`,
      [...entries.map(([, value]) => value), id]
    );
  }
}

export function getBorrowingHistory(memberId, limit = 100) {
  return query(
    `SELECT l.id, l.issued_at, l.due_at, l.returned_at, l.status, l.renewals_count,
            l.return_condition, b.title, b.author, b.isbn, bc.barcode
       FROM loans l
       JOIN books b ON b.id = l.book_id
       JOIN book_copies bc ON bc.id = l.copy_id
      WHERE l.member_id = ?
      ORDER BY l.issued_at DESC LIMIT ?`,
    [memberId, limit]
  );
}
