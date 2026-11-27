import { pool, query, queryOne } from '../db/pool.js';

const FINE_SELECT = `f.id, f.member_id, f.loan_id, f.reason, f.amount, f.days_late, f.rate_per_day,
  f.status, f.issued_at, f.paid_at, f.payment_reference, f.notes,
  u.name AS member_name, u.email AS member_email, m.membership_no,
  b.title AS book_title, b.isbn AS book_isbn, l.due_at, l.returned_at`;

const FINE_JOINS = `FROM fines f
  JOIN members m ON m.id = f.member_id
  JOIN users u ON u.id = m.user_id
  LEFT JOIN loans l ON l.id = f.loan_id
  LEFT JOIN books b ON b.id = l.book_id`;

export async function listFines(filters = {}, pagination = { limit: 20, offset: 0 }, memberId = null) {
  const where = [];
  const params = [];
  if (memberId) {
    where.push('f.member_id = ?');
    params.push(memberId);
  }
  if (filters.status) {
    where.push('f.status = ?');
    params.push(filters.status);
  }
  if (filters.from) {
    where.push('f.issued_at >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    where.push('f.issued_at <= ?');
    params.push(filters.to);
  }
  if (filters.q) {
    where.push('(u.name LIKE ? OR u.email LIKE ? OR m.membership_no LIKE ? OR f.payment_reference LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return query(
    `SELECT ${FINE_SELECT} ${FINE_JOINS} ${clause}
      ORDER BY f.issued_at DESC, f.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countFines(filters = {}, memberId = null) {
  const where = [];
  const params = [];
  if (memberId) {
    where.push('f.member_id = ?');
    params.push(memberId);
  }
  if (filters.status) {
    where.push('f.status = ?');
    params.push(filters.status);
  }
  if (filters.from) {
    where.push('f.issued_at >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    where.push('f.issued_at <= ?');
    params.push(filters.to);
  }
  if (filters.q) {
    where.push('(u.name LIKE ? OR u.email LIKE ? OR m.membership_no LIKE ? OR f.payment_reference LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const row = await queryOne(`SELECT COUNT(*) AS total ${FINE_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${FINE_SELECT} ${FINE_JOINS} WHERE f.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function findUnpaidLateFine(loanId, connection) {
  return connection.execute(
    `SELECT id, amount, days_late, status FROM fines
      WHERE loan_id = ? AND reason = 'late' AND status = 'unpaid' LIMIT 1`,
    [loanId]
  ).then(([rows]) => rows[0] || null);
}

export async function upsertLateFine(connection, { loanId, memberId, amount, daysLate, ratePerDay }) {
  const existing = await findUnpaidLateFine(loanId, connection);
  if (existing) {
    await connection.execute(
      `UPDATE fines SET amount = ?, days_late = ?, rate_per_day = ? WHERE id = ?`,
      [amount, daysLate, ratePerDay, existing.id]
    );
    return existing.id;
  }
  const [result] = await connection.execute(
    `INSERT INTO fines (member_id, loan_id, reason, amount, days_late, rate_per_day, status)
     VALUES (?, ?, 'late', ?, ?, ?, 'unpaid')`,
    [memberId, loanId, amount, daysLate, ratePerDay]
  );
  return result.insertId;
}

export async function removeUnpaidLateFine(connection, loanId) {
  await connection.execute(
    `DELETE FROM fines WHERE loan_id = ? AND reason = 'late' AND status = 'unpaid'`,
    [loanId]
  );
}

export async function createFine(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO fines (member_id, loan_id, reason, amount, days_late, rate_per_day, status, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.member_id,
      data.loan_id || null,
      data.reason,
      data.amount,
      data.days_late || null,
      data.rate_per_day || null,
      data.status || 'unpaid',
      data.notes || null
    ]
  );
  return result.insertId;
}

export async function markPaid(connection, id, { paymentReference = null, notes = null } = {}) {
  const [result] = await connection.execute(
    `UPDATE fines
        SET status = 'paid', paid_at = NOW(), payment_reference = ?, notes = COALESCE(?, notes)
      WHERE id = ? AND status = 'unpaid'`,
    [paymentReference, notes, id]
  );
  return result.affectedRows > 0;
}

export async function waiveFine(connection, id, notes = null) {
  const [result] = await connection.execute(
    `UPDATE fines SET status = 'waived', notes = COALESCE(?, notes) WHERE id = ? AND status = 'unpaid'`,
    [notes, id]
  );
  return result.affectedRows > 0;
}

export async function unpaidTotal(memberId, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
       FROM fines WHERE member_id = ? AND status = 'unpaid'`,
    [memberId]
  );
  return { total: Number(rows[0]?.total || 0), count: Number(rows[0]?.count || 0) };
}

export function overdueLoansForAccrual(connection = pool) {
  return connection.execute(
    `SELECT id, member_id, due_at FROM loans
      WHERE status = 'active'
        AND returned_at IS NULL
        AND due_at < NOW()
        AND (dropbox_status IS NULL OR dropbox_status <> 'dropped')`
  ).then(([rows]) => rows);
}
