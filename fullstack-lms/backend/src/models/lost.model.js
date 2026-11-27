import { pool, query, queryOne } from '../db/pool.js';

const REPORT_SELECT = `r.id, r.loan_id, r.copy_id, r.book_id, r.member_id, r.reported_by_user_id,
  r.reason, r.details, r.status, r.resolution, r.replacement_cost, r.fine_id,
  r.resolved_by_user_id, r.resolved_at, r.created_at, r.updated_at,
  b.title AS book_title, b.author AS book_author, bc.barcode,
  u.name AS member_name, m.membership_no, ru.name AS reported_by_name,
  f.status AS fine_status, f.amount AS fine_amount`;

const REPORT_JOINS = `FROM lost_book_reports r
  JOIN books b ON b.id = r.book_id
  JOIN book_copies bc ON bc.id = r.copy_id
  JOIN members m ON m.id = r.member_id
  JOIN users u ON u.id = m.user_id
  JOIN users ru ON ru.id = r.reported_by_user_id
  LEFT JOIN fines f ON f.id = r.fine_id`;

function buildWhere(filters = {}) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.reason) {
    where.push('r.reason = ?');
    params.push(filters.reason);
  }
  if (filters.q) {
    where.push('(b.title LIKE ? OR b.author LIKE ? OR bc.barcode LIKE ? OR u.name LIKE ? OR m.membership_no LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like, like);
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export async function listReports(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = buildWhere(filters);
  return query(
    `SELECT ${REPORT_SELECT} ${REPORT_JOINS} ${clause}
      ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countReports(filters = {}) {
  const { clause, params } = buildWhere(filters);
  const row = await queryOne(`SELECT COUNT(*) AS total ${REPORT_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findByMember(memberId) {
  return query(
    `SELECT ${REPORT_SELECT} ${REPORT_JOINS}
      WHERE r.member_id = ? ORDER BY r.created_at DESC, r.id DESC LIMIT 200`,
    [memberId]
  );
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${REPORT_SELECT} ${REPORT_JOINS} WHERE r.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function create(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO lost_book_reports
      (loan_id, copy_id, book_id, member_id, reported_by_user_id, reason, details, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'reported')`,
    [
      data.loan_id || null,
      data.copy_id,
      data.book_id,
      data.member_id,
      data.reported_by_user_id,
      data.reason,
      data.details || null
    ]
  );
  return result.insertId;
}

export async function setResolution(connection, id, { status, resolution, replacementCost, fineId, resolvedBy }) {
  const [result] = await connection.execute(
    `UPDATE lost_book_reports
        SET status = ?, resolution = ?, replacement_cost = ?, fine_id = ?,
            resolved_by_user_id = ?, resolved_at = NOW()
      WHERE id = ?`,
    [status, resolution, replacementCost, fineId || null, resolvedBy, id]
  );
  return result.affectedRows > 0;
}

export async function markResolved(connection, id, resolvedBy) {
  const [result] = await connection.execute(
    `UPDATE lost_book_reports
        SET status = 'resolved', resolved_by_user_id = ?, resolved_at = NOW()
      WHERE id = ?`,
    [resolvedBy, id]
  );
  return result.affectedRows > 0;
}
