import { pool } from '../db/pool.js';

const RENEWAL_SELECT = `r.id, r.member_id, r.loan_id, r.reason, r.status, r.policy_outcome,
  r.policy_details, r.decision_notes, r.decided_by_user_id, r.decided_at, r.executed_at,
  r.execution_notes, r.created_at, r.updated_at,
  m.membership_no, u.name AS member_name, u.id AS user_id,
  b.title AS book_title, l.due_at, l.renewals_count, l.status AS loan_status`;

const RENEWAL_JOINS = `FROM renewal_requests r
  JOIN members m ON m.id = r.member_id
  JOIN users u ON u.id = m.user_id
  LEFT JOIN loans l ON l.id = r.loan_id
  LEFT JOIN books b ON b.id = l.book_id`;

const FINE_SELECT = `a.id, a.member_id, a.fine_id, a.reason, a.status, a.policy_outcome,
  a.policy_details, a.decision_notes, a.relief, a.adjusted_amount, a.decided_by_user_id,
  a.decided_at, a.created_at, a.updated_at,
  m.membership_no, u.name AS member_name, u.id AS user_id,
  f.amount AS fine_amount, f.reason AS fine_reason, f.status AS fine_status`;

const FINE_JOINS = `FROM fine_appeals a
  JOIN members m ON m.id = a.member_id
  JOIN users u ON u.id = m.user_id
  LEFT JOIN fines f ON f.id = a.fine_id`;

function buildWhere(filters = {}, memberId = null, prefix = 'r') {
  const clauses = [];
  const params = [];
  if (memberId) {
    clauses.push(`${prefix}.member_id = ?`);
    params.push(memberId);
  }
  if (filters.status) {
    clauses.push(`${prefix}.status = ?`);
    params.push(filters.status);
  }
  if (filters.q) {
    clauses.push(prefix === 'r'
      ? '(u.name LIKE ? OR m.membership_no LIKE ? OR r.reason LIKE ? OR b.title LIKE ?)'
      : '(u.name LIKE ? OR m.membership_no LIKE ? OR a.reason LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like);
    if (prefix === 'r') params.push(like);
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

export function listRenewalRequests(
  filters = {},
  pagination = { limit: 20, offset: 0 },
  memberId = null
) {
  const { clause, params } = buildWhere(filters, memberId, 'r');
  return pool.execute(
    `SELECT ${RENEWAL_SELECT} ${RENEWAL_JOINS} ${clause}
      ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  ).then(([rows]) => rows);
}

export async function countRenewalRequests(filters = {}, memberId = null) {
  const { clause, params } = buildWhere(filters, memberId, 'r');
  const [rows] = await pool.execute(`SELECT COUNT(*) AS total ${RENEWAL_JOINS} ${clause}`, params);
  return Number(rows[0]?.total || 0);
}

export function findRenewalRequest(id, connection = pool) {
  return connection.execute(
    `SELECT ${RENEWAL_SELECT} ${RENEWAL_JOINS} WHERE r.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function listFineAppeals(
  filters = {},
  pagination = { limit: 20, offset: 0 },
  memberId = null
) {
  const { clause, params } = buildWhere(filters, memberId, 'a');
  return pool.execute(
    `SELECT ${FINE_SELECT} ${FINE_JOINS} ${clause}
      ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  ).then(([rows]) => rows);
}

export async function countFineAppeals(filters = {}, memberId = null) {
  const { clause, params } = buildWhere(filters, memberId, 'a');
  const [rows] = await pool.execute(`SELECT COUNT(*) AS total ${FINE_JOINS} ${clause}`, params);
  return Number(rows[0]?.total || 0);
}

export function findFineAppeal(id, connection = pool) {
  return connection.execute(
    `SELECT ${FINE_SELECT} ${FINE_JOINS} WHERE a.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function historyForMember(memberId, connection = pool) {
  return connection.execute(
    `SELECT id, fine_id, status, policy_outcome, decided_at
       FROM fine_appeals
      WHERE member_id = ? AND status IN ('approved', 'rejected')
      ORDER BY decided_at ASC, id ASC`,
    [memberId]
  ).then(([rows]) => rows);
}

export async function findFine(fineId, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT f.id, f.member_id, f.loan_id, f.reason, f.amount, f.days_late, f.rate_per_day,
            f.status, f.issued_at, f.notes,
            m.status AS member_status, m.id AS member_id
       FROM fines f
       JOIN members m ON m.id = f.member_id
      WHERE f.id = ? LIMIT 1`,
    [fineId]
  );
  return rows[0] || null;
}

export async function findLoan(loanId, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT l.id, l.member_id, l.book_id, l.copy_id, l.status, l.due_at, l.renewals_count,
            l.issued_at, l.returned_at, m.status AS member_status
       FROM loans l
       JOIN members m ON m.id = l.member_id
      WHERE l.id = ? LIMIT 1`,
    [loanId]
  );
  return rows[0] || null;
}

export async function insertRenewalRequest(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO renewal_requests
       (member_id, loan_id, reason, status, policy_outcome, policy_details)
     VALUES (?, ?, ?, 'pending', ?, ?)`,
    [data.memberId, data.loanId, data.reason || null, data.policyOutcome, data.policyDetails]
  );
  return Number(result.insertId);
}

export async function insertFineAppeal(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO fine_appeals
       (member_id, fine_id, reason, status, policy_outcome, policy_details)
     VALUES (?, ?, ?, 'pending', ?, ?)`,
    [data.memberId, data.fineId, data.reason, data.policyOutcome, data.policyDetails]
  );
  return Number(result.insertId);
}

export async function updateRenewalRequest(connection, id, data) {
  const sets = [];
  const params = [];
  if (data.status !== undefined) {
    sets.push('status = ?');
    params.push(data.status);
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
  if (data.executionNotes !== undefined) {
    sets.push('execution_notes = ?');
    params.push(data.executionNotes || null);
  }
  if (data.executedAt !== undefined) {
    sets.push('executed_at = ?');
    params.push(data.executedAt || null);
  }
  if (!sets.length) return false;
  const [result] = await connection.execute(
    `UPDATE renewal_requests SET ${sets.join(', ')} WHERE id = ?`,
    [...params, id]
  );
  return result.affectedRows > 0;
}

export async function updateFineAppeal(connection, id, data) {
  const sets = [];
  const params = [];
  if (data.status !== undefined) {
    sets.push('status = ?');
    params.push(data.status);
  }
  if (data.decisionNotes !== undefined) {
    sets.push('decision_notes = ?');
    params.push(data.decisionNotes || null);
  }
  if (data.relief !== undefined) {
    sets.push('relief = ?');
    params.push(data.relief || null);
  }
  if (data.adjustedAmount !== undefined) {
    sets.push('adjusted_amount = ?');
    params.push(data.adjustedAmount);
  }
  if (data.decidedBy !== undefined) {
    sets.push('decided_by_user_id = ?');
    params.push(data.decidedBy || null);
    sets.push('decided_at = NOW()');
  }
  if (!sets.length) return false;
  const [result] = await connection.execute(
    `UPDATE fine_appeals SET ${sets.join(', ')} WHERE id = ?`,
    [...params, id]
  );
  return result.affectedRows > 0;
}

export async function pendingForFine(fineId, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT id, status FROM fine_appeals WHERE fine_id = ? AND status = 'pending' LIMIT 1`,
    [fineId]
  );
  return rows[0] || null;
}

export async function applyFineAdjustment(connection, fineId, amount, notes) {
  const [result] = await connection.execute(
    `UPDATE fines SET amount = ?, notes = ? WHERE id = ? AND status = 'unpaid'`,
    [amount, notes, fineId]
  );
  return result.affectedRows > 0;
}
