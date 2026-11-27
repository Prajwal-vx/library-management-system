import { pool, query, queryOne } from '../db/pool.js';

const TX_SELECT = `t.id, t.terminal_id, t.session_id, t.transaction_type, t.member_id, t.copy_id,
  t.loan_id, t.performed_by_user_id, t.status, t.reason, t.payload, t.created_at,
  kt.terminal_code, kt.label AS terminal_label,
  m.membership_no, u.name AS member_name,
  au.name AS actor_name, bc.barcode`;

const TX_JOINS = `FROM kiosk_transactions t
  JOIN kiosk_terminals kt ON kt.id = t.terminal_id
  JOIN users au ON au.id = t.performed_by_user_id
  LEFT JOIN members m ON m.id = t.member_id
  LEFT JOIN users u ON u.id = m.user_id
  LEFT JOIN book_copies bc ON bc.id = t.copy_id`;

const ERR_SELECT = `e.id, e.transaction_id, e.terminal_id, e.session_id, e.user_id,
  e.error_code, e.message, e.payload, e.created_at,
  kt.terminal_code, u.name AS actor_name`;

const ERR_JOINS = `FROM kiosk_errors e
  LEFT JOIN kiosk_terminals kt ON kt.id = e.terminal_id
  LEFT JOIN users u ON u.id = e.user_id`;

function transactionFilters(filters = {}) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('t.status = ?');
    params.push(filters.status);
  }
  if (filters.transaction_type) {
    where.push('t.transaction_type = ?');
    params.push(filters.transaction_type);
  }
  if (filters.terminal_id) {
    where.push('t.terminal_id = ?');
    params.push(filters.terminal_id);
  }
  if (filters.member_id) {
    where.push('t.member_id = ?');
    params.push(filters.member_id);
  }
  if (filters.owner_user_id) {
    const clauses = ['t.performed_by_user_id = ?'];
    params.push(filters.owner_user_id);
    if (filters.member_id) {
      clauses.push('t.member_id = ?');
      params.push(filters.member_id);
    }
    where.push(`(${clauses.join(' OR ')})`);
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

function errorFilters(filters = {}) {
  const where = [];
  const params = [];
  if (filters.terminal_id) {
    where.push('e.terminal_id = ?');
    params.push(filters.terminal_id);
  }
  if (filters.owner_user_id) {
    where.push('e.user_id = ?');
    params.push(filters.owner_user_id);
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export async function listTerminals(connection = pool) {
  const [rows] = await connection.execute(
    `SELECT id, terminal_code, label, location, status, created_at
       FROM kiosk_terminals ORDER BY label, id`
  );
  return rows;
}

export async function findTerminal(id, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT id, terminal_code, label, location, status FROM kiosk_terminals WHERE id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

export async function findTerminalByCode(code, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT id, terminal_code, label, location, status FROM kiosk_terminals
      WHERE terminal_code = ? LIMIT 1`,
    [code]
  );
  return rows[0] || null;
}

export async function insertSession(connection, { terminalId, operatorId, notes = null }) {
  const [result] = await connection.execute(
    `INSERT INTO kiosk_sessions (terminal_id, operator_user_id, status, notes)
     VALUES (?, ?, 'open', ?)`,
    [terminalId, operatorId, notes || null]
  );
  return result.insertId;
}

export async function findSession(id, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT s.id, s.terminal_id, s.operator_user_id, s.status, s.started_at, s.ended_at, s.notes,
            kt.terminal_code, kt.label AS terminal_label, kt.status AS terminal_status
       FROM kiosk_sessions s
       JOIN kiosk_terminals kt ON kt.id = s.terminal_id
      WHERE s.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

export async function closeSession(connection, id, endedAt) {
  const [result] = await connection.execute(
    `UPDATE kiosk_sessions SET status = 'closed', ended_at = ?
      WHERE id = ? AND status = 'open'`,
    [endedAt, id]
  );
  return result.affectedRows > 0;
}

export async function insertTransaction(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO kiosk_transactions
       (terminal_id, session_id, transaction_type, member_id, copy_id, loan_id,
        performed_by_user_id, status, reason, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.terminal_id,
      data.session_id || null,
      data.transaction_type,
      data.member_id || null,
      data.copy_id || null,
      data.loan_id || null,
      data.performed_by_user_id,
      data.status,
      data.reason || null,
      data.payload ? JSON.stringify(data.payload) : null
    ]
  );
  return result.insertId;
}

export async function insertError(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO kiosk_errors
       (transaction_id, terminal_id, session_id, user_id, error_code, message, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.transaction_id || null,
      data.terminal_id || null,
      data.session_id || null,
      data.user_id || null,
      data.error_code || 'KIOSK_ERROR',
      data.message || 'Kiosk transaction failed',
      data.payload ? JSON.stringify(data.payload) : null
    ]
  );
  return result.insertId;
}

export async function listTransactions(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = transactionFilters(filters);
  return query(
    `SELECT ${TX_SELECT} ${TX_JOINS} ${clause}
      ORDER BY t.created_at DESC, t.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countTransactions(filters = {}) {
  const { clause, params } = transactionFilters(filters);
  const row = await queryOne(
    `SELECT COUNT(*) AS total FROM kiosk_transactions t ${clause}`,
    params
  );
  return Number(row?.total || 0);
}

export async function listErrors(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = errorFilters(filters);
  return query(
    `SELECT ${ERR_SELECT} ${ERR_JOINS} ${clause}
      ORDER BY e.created_at DESC, e.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countErrors(filters = {}) {
  const { clause, params } = errorFilters(filters);
  const row = await queryOne(
    `SELECT COUNT(*) AS total FROM kiosk_errors e ${clause}`,
    params
  );
  return Number(row?.total || 0);
}

export async function findMemberEligibility(memberId, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT m.id, m.status, m.membership_expires_at, u.status AS user_status,
            m.trust_tier, m.max_loans_override
       FROM members m
       JOIN users u ON u.id = m.user_id
      WHERE m.id = ? LIMIT 1`,
    [memberId]
  );
  return rows[0] || null;
}

export async function findCopyEligibility(copyId, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT bc.id AS copy_id, bc.book_id, bc.barcode, bc.status,
            b.is_active AS book_is_active, b.title AS book_title, b.shelf_id, b.category_id
       FROM book_copies bc
       JOIN books b ON b.id = bc.book_id
      WHERE bc.id = ? LIMIT 1`,
    [copyId]
  );
  return rows[0] || null;
}

export async function findActiveLoanForCopy(copyId, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT id, member_id, book_id, copy_id, status, due_at
       FROM loans
      WHERE copy_id = ? AND status = 'active'
      ORDER BY issued_at DESC, id DESC LIMIT 1`,
    [copyId]
  );
  return rows[0] || null;
}
