import { pool } from '../db/pool.js';

const COPY_SELECT = `bc.id, bc.book_id, bc.barcode, bc.status, bc.condition_grade,
  bc.condition_notes, bc.needs_repair, bc.needs_replacement, bc.condition_updated_at,
  b.title, b.author, b.isbn`;

function buildCopyWhere(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.status === 'needs_repair') {
    clauses.push('bc.needs_repair = 1');
  } else if (filters.status === 'needs_replacement') {
    clauses.push('bc.needs_replacement = 1');
  }
  if (filters.q) {
    clauses.push('(bc.barcode LIKE ? OR b.title LIKE ? OR b.author LIKE ? OR b.isbn LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like);
  }
  return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

const COPY_JOINS = `FROM book_copies bc JOIN books b ON b.id = bc.book_id`;

export function listCopies(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = buildCopyWhere(filters);
  return pool.execute(
    `SELECT ${COPY_SELECT} ${COPY_JOINS} ${clause}
      ORDER BY bc.needs_replacement DESC, bc.needs_repair DESC,
               bc.condition_updated_at DESC, bc.id DESC
      LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  ).then(([rows]) => rows);
}

export async function countCopies(filters = {}) {
  const { clause, params } = buildCopyWhere(filters);
  const [rows] = await pool.execute(`SELECT COUNT(*) AS total ${COPY_JOINS} ${clause}`, params);
  return Number(rows[0]?.total || 0);
}

export function findCopy(copyId, connection = pool) {
  return connection.execute(
    `SELECT ${COPY_SELECT} ${COPY_JOINS} WHERE bc.id = ? LIMIT 1`,
    [copyId]
  ).then(([rows]) => rows[0] || null);
}

export function listHistory(copyId, connection = pool) {
  return connection.execute(
    `SELECT h.id, h.loan_id, h.member_id, h.stage, h.condition_grade, h.notes,
            h.recorded_by_user_id, u.name AS recorded_by_name, h.created_at
       FROM book_conditions h
       LEFT JOIN users u ON u.id = h.recorded_by_user_id
      WHERE h.copy_id = ?
      ORDER BY h.created_at DESC, h.id DESC
      LIMIT 100`,
    [copyId]
  ).then(([rows]) => rows);
}

export async function insertCondition(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO book_conditions
       (loan_id, copy_id, member_id, stage, condition_grade, notes, recorded_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [data.loanId || null, data.copyId, data.memberId || null, data.stage, data.grade, data.notes || null, data.userId]
  );
  return Number(result.insertId);
}

export function findCondition(id, connection = pool) {
  return connection.execute(
    `SELECT id, loan_id, copy_id, member_id, stage, condition_grade, notes,
            recorded_by_user_id, created_at
       FROM book_conditions WHERE id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function updateCopyCondition(connection, copyId, data = {}) {
  const sets = ['condition_grade = ?', 'condition_updated_at = NOW()'];
  const params = [data.grade];
  if (data.notes !== undefined) {
    sets.push('condition_notes = ?');
    params.push(data.notes || null);
  }
  if (data.needsRepair !== undefined) {
    sets.push('needs_repair = ?');
    params.push(data.needsRepair ? 1 : 0);
  }
  if (data.needsReplacement !== undefined) {
    sets.push('needs_replacement = ?');
    params.push(data.needsReplacement ? 1 : 0);
  }
  await connection.execute(
    `UPDATE book_copies SET ${sets.join(', ')} WHERE id = ?`,
    [...params, copyId]
  );
}

export async function setFlags(connection, copyId, data = {}) {
  const sets = ['condition_updated_at = NOW()'];
  const params = [];
  if (data.needsRepair !== undefined) {
    sets.push('needs_repair = ?');
    params.push(data.needsRepair ? 1 : 0);
  }
  if (data.needsReplacement !== undefined) {
    sets.push('needs_replacement = ?');
    params.push(data.needsReplacement ? 1 : 0);
  }
  if (data.grade !== undefined) {
    sets.push('condition_grade = ?');
    params.push(data.grade);
  }
  if (data.notes !== undefined) {
    sets.push('condition_notes = ?');
    params.push(data.notes || null);
  }
  if (sets.length === 1) return false;
  const [result] = await connection.execute(
    `UPDATE book_copies SET ${sets.join(', ')} WHERE id = ?`,
    [...params, copyId]
  );
  return result.affectedRows > 0;
}

export async function clearRepair(connection, copyId, notes = null) {
  const [result] = await connection.execute(
    `UPDATE book_copies
        SET needs_repair = 0, condition_notes = COALESCE(?, condition_notes),
            condition_updated_at = NOW()
      WHERE id = ?`,
    [notes, copyId]
  );
  return result.affectedRows > 0;
}

export async function updateLoanCondition(connection, loanId, { stage, grade }) {
  if (stage === 'issue') {
    await connection.execute('UPDATE loans SET issue_condition = ? WHERE id = ?', [grade, loanId]);
  } else if (stage === 'return') {
    await connection.execute('UPDATE loans SET return_condition_grade = ? WHERE id = ?', [grade, loanId]);
  }
}
