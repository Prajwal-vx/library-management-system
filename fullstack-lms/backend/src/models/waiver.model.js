import { pool } from '../db/pool.js';

const CREDIT_SELECT = `c.id, c.member_id, c.source, c.amount, c.reason, c.related_id,
  c.used_at, c.used_by_request_id, c.created_at, m.membership_no, u.name AS member_name,
  u.id AS user_id`;

const CREDIT_JOINS = `FROM fine_waiver_credits c
  JOIN members m ON m.id = c.member_id
  JOIN users u ON u.id = m.user_id`;

const REQUEST_SELECT = `r.id, r.member_id, r.fine_id, r.credit_id, r.amount, r.reason, r.status,
  r.decision_notes, r.decided_by_user_id, r.decided_at, r.created_at,
  m.membership_no, u.name AS member_name, u.id AS user_id,
  f.amount AS fine_amount, f.status AS fine_status`;

const REQUEST_JOINS = `FROM fine_waiver_requests r
  JOIN members m ON m.id = r.member_id
  JOIN users u ON u.id = m.user_id
  LEFT JOIN fines f ON f.id = r.fine_id`;

function buildWhere(filters = {}, memberId = null, prefix = 'r') {
  const clauses = [];
  const params = [];
  if (memberId) {
    clauses.push(`${prefix}.member_id = ?`);
    params.push(memberId);
  }
  if (filters.status) {
    if (prefix === 'c' && filters.status === 'unused') {
      clauses.push('c.used_at IS NULL');
    } else if (prefix === 'c' && filters.status === 'used') {
      clauses.push('c.used_at IS NOT NULL');
    } else {
      clauses.push(`${prefix}.status = ?`);
      params.push(filters.status);
    }
  }
  if (filters.q) {
    if (prefix === 'c') {
      clauses.push('(u.name LIKE ? OR m.membership_no LIKE ? OR c.reason LIKE ?)');
    } else {
      clauses.push('(u.name LIKE ? OR m.membership_no LIKE ? OR r.reason LIKE ?)');
    }
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  if (filters.from) {
    clauses.push(`${prefix}.created_at >= ?`);
    params.push(filters.from);
  }
  if (filters.to) {
    clauses.push(`${prefix}.created_at <= ?`);
    params.push(filters.to);
  }
  return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export function listCredits({ memberId = null, filters = {}, pagination = { limit: 20, offset: 0 } } = {}) {
  const { clause, params } = buildWhere(filters, memberId, 'c');
  return pool.execute(
    `SELECT ${CREDIT_SELECT} ${CREDIT_JOINS} ${clause}
      ORDER BY c.created_at DESC, c.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  ).then(([rows]) => rows);
}

export async function countCredits({ memberId = null, filters = {} } = {}) {
  const { clause, params } = buildWhere(filters, memberId, 'c');
  const [rows] = await pool.execute(`SELECT COUNT(*) AS total ${CREDIT_JOINS} ${clause}`, params);
  return Number(rows[0]?.total || 0);
}

export function listRequests({ memberId = null, filters = {}, pagination = { limit: 20, offset: 0 } } = {}) {
  const { clause, params } = buildWhere(filters, memberId, 'r');
  return pool.execute(
    `SELECT ${REQUEST_SELECT} ${REQUEST_JOINS} ${clause}
      ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  ).then(([rows]) => rows);
}

export async function countRequests({ memberId = null, filters = {} } = {}) {
  const { clause, params } = buildWhere(filters, memberId, 'r');
  const [rows] = await pool.execute(`SELECT COUNT(*) AS total ${REQUEST_JOINS} ${clause}`, params);
  return Number(rows[0]?.total || 0);
}

export function findCredit(id, connection = pool) {
  return connection.execute(
    `SELECT ${CREDIT_SELECT} ${CREDIT_JOINS} WHERE c.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function findRequest(id, connection = pool) {
  return connection.execute(
    `SELECT ${REQUEST_SELECT} ${REQUEST_JOINS} WHERE r.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function findFine(fineId, connection = pool) {
  return connection.execute(
    'SELECT id, member_id, amount, status FROM fines WHERE id = ? LIMIT 1',
    [fineId]
  ).then(([rows]) => rows[0] || null);
}

export function unusedCredits(memberId, connection = pool) {
  return connection.execute(
    `SELECT id, amount FROM fine_waiver_credits
      WHERE member_id = ? AND used_at IS NULL
      ORDER BY created_at ASC, id ASC`,
    [memberId]
  ).then(([rows]) => rows);
}

export async function unusedTotal(memberId, connection = pool) {
  const [rows] = await connection.execute(
    'SELECT COALESCE(SUM(amount), 0) AS total FROM fine_waiver_credits WHERE member_id = ? AND used_at IS NULL',
    [memberId]
  );
  return Number(rows[0]?.total || 0);
}

export async function insertCredit(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO fine_waiver_credits
       (member_id, source, amount, reason, related_id, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [data.memberId, data.source, data.amount, data.reason || null, data.relatedId || null, data.createdBy || null]
  );
  return Number(result.insertId);
}

export async function markCreditUsed(connection, creditId, requestId) {
  const [result] = await connection.execute(
    `UPDATE fine_waiver_credits
        SET used_at = NOW(), used_by_request_id = ?
      WHERE id = ? AND used_at IS NULL`,
    [requestId, creditId]
  );
  return result.affectedRows > 0;
}

export async function insertRequest(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO fine_waiver_requests (member_id, fine_id, credit_id, amount, reason)
     VALUES (?, ?, ?, ?, ?)`,
    [data.memberId, data.fineId || null, data.creditId || null, data.amount, data.reason]
  );
  return Number(result.insertId);
}

export async function updateRequest(connection, id, data) {
  const sets = [];
  const params = [];
  if (data.status !== undefined) {
    sets.push('status = ?');
    params.push(data.status);
  }
  if (data.creditId !== undefined) {
    sets.push('credit_id = ?');
    params.push(data.creditId);
  }
  if (data.decisionNotes !== undefined) {
    sets.push('decision_notes = ?');
    params.push(data.decisionNotes || null);
  }
  if (data.decidedBy !== undefined) {
    sets.push('decided_by_user_id = ?');
    params.push(data.decidedBy || null);
    sets.push('decided_at = NOW()');
  }
  if (!sets.length) return false;
  const [result] = await connection.execute(
    `UPDATE fine_waiver_requests SET ${sets.join(', ')} WHERE id = ?`,
    [...params, id]
  );
  return result.affectedRows > 0;
}

export function findCreditBySourceAndRelated(source, relatedId, connection = pool) {
  return connection.execute(
    `SELECT id, member_id, amount, source, related_id, used_at
       FROM fine_waiver_credits
      WHERE source = ? AND related_id = ? LIMIT 1`,
    [source, relatedId]
  ).then(([rows]) => rows[0] || null);
}
