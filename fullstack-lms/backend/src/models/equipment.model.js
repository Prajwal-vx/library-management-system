import { pool, query, queryOne } from '../db/pool.js';

const like = (value) => `%${String(value)}%`;

export function listCategories(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const params = [];
  const clauses = [];
  if (filters.q) {
    clauses.push('name LIKE ?');
    params.push(like(filters.q));
  }
  if (filters.active === 'true' || filters.active === true || filters.active === '1') {
    clauses.push('is_active = 1');
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return query(
    `SELECT id, name, description, icon, is_active, created_at, updated_at
       FROM equipment_categories ${where} ORDER BY name LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countCategories(filters = {}) {
  const params = [];
  const clauses = [];
  if (filters.q) {
    clauses.push('name LIKE ?');
    params.push(like(filters.q));
  }
  if (filters.active === 'true' || filters.active === true || filters.active === '1') {
    clauses.push('is_active = 1');
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const row = await queryOne(`SELECT COUNT(*) AS total FROM equipment_categories ${where}`, params);
  return Number(row?.total || 0);
}

export function findCategoryById(id, connection = pool) {
  return connection
    .execute(
      `SELECT id, name, description, icon, is_active, created_at, updated_at
         FROM equipment_categories WHERE id = ? LIMIT 1`,
      [id]
    )
    .then(([rows]) => rows[0] || null);
}

export async function createCategory(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO equipment_categories (name, description, icon, is_active)
     VALUES (?, ?, ?, ?)`,
    [data.name, data.description || null, data.icon || null, data.isActive === false ? 0 : 1]
  );
  return result.insertId;
}

const ASSET_SELECT = `ea.id, ea.asset_tag, ea.category_id, ea.name, ea.model, ea.serial_number,
  ea.condition_grade, ea.status, ea.location, ea.notes, ea.acquired_at,
  ea.created_by_user_id, ea.created_at, ea.updated_at,
  ec.name AS category_name,
  el.id AS active_loan_id, el.due_at AS active_due_at, el.issued_at AS active_issued_at`;

const ASSET_JOINS = `FROM equipment_assets ea
  LEFT JOIN equipment_categories ec ON ec.id = ea.category_id
  LEFT JOIN equipment_loans el ON el.asset_id = ea.id AND el.status = 'active'`;

function assetWhere(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.q) {
    clauses.push('(ea.name LIKE ? OR ea.asset_tag LIKE ? OR ea.serial_number LIKE ? OR ea.model LIKE ?)');
    const value = like(filters.q);
    params.push(value, value, value, value);
  }
  if (filters.status) {
    clauses.push('ea.status = ?');
    params.push(filters.status);
  }
  if (filters.category_id) {
    clauses.push('ea.category_id = ?');
    params.push(filters.category_id);
  }
  return {
    clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  };
}

export async function listAssets(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = assetWhere(filters);
  return query(
    `SELECT ${ASSET_SELECT} ${ASSET_JOINS} ${clause}
      ORDER BY ea.created_at DESC, ea.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countAssets(filters = {}) {
  const { clause, params } = assetWhere(filters);
  const row = await queryOne(`SELECT COUNT(*) AS total ${ASSET_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findAssetById(id, connection = pool, lock = false) {
  return connection
    .execute(`SELECT ${ASSET_SELECT} ${ASSET_JOINS} WHERE ea.id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [id])
    .then(([rows]) => rows[0] || null);
}

export async function createAsset(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO equipment_assets
       (asset_tag, category_id, name, model, serial_number, condition_grade,
        status, location, notes, acquired_at, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.assetTag,
      data.categoryId,
      data.name,
      data.model || null,
      data.serialNumber || null,
      data.conditionGrade || 'good',
      data.status || 'available',
      data.location || null,
      data.notes || null,
      data.acquiredAt || null,
      data.createdByUserId || null
    ]
  );
  return result.insertId;
}

export async function setAssetStatus(connection, id, status) {
  await connection.execute('UPDATE equipment_assets SET status = ? WHERE id = ?', [status, id]);
}

export async function createLoan(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO equipment_loans
       (asset_id, borrower_user_id, member_id, issued_by_user_id, issued_at, due_at,
        status, issue_condition, notes)
     VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    [
      data.assetId,
      data.borrowerUserId,
      data.memberId || null,
      data.issuedByUserId,
      data.issuedAt || toDbNow(),
      data.dueAt,
      data.issueCondition || null,
      data.notes || null
    ]
  );
  return result.insertId;
}

function toDbNow() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

const LOAN_SELECT = `el.id, el.asset_id, el.borrower_user_id, el.member_id, el.issued_by_user_id,
  el.issued_at, el.due_at, el.returned_at, el.status, el.issue_condition, el.return_condition,
  el.days_late, el.estimated_fee, el.notes, el.created_at, el.updated_at,
  ea.asset_tag, ea.name AS asset_name, ea.model AS asset_model, ea.category_id,
  ec.name AS category_name,
  borrower.name AS borrower_name, borrower.email AS borrower_email,
  issuer.name AS issued_by_name, m.membership_no`;

const LOAN_JOINS = `FROM equipment_loans el
  JOIN equipment_assets ea ON ea.id = el.asset_id
  LEFT JOIN equipment_categories ec ON ec.id = ea.category_id
  JOIN users borrower ON borrower.id = el.borrower_user_id
  JOIN users issuer ON issuer.id = el.issued_by_user_id
  LEFT JOIN members m ON m.id = el.member_id`;

function loanWhere(filters = {}, options = {}) {
  const clauses = [];
  const params = [];
  if (filters.status) {
    clauses.push('el.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    clauses.push('(ea.name LIKE ? OR ea.asset_tag LIKE ? OR borrower.name LIKE ?)');
    const value = like(filters.q);
    params.push(value, value, value);
  }
  if (filters.asset_id) {
    clauses.push('el.asset_id = ?');
    params.push(filters.asset_id);
  }
  if (options.borrowerUserId) {
    clauses.push('el.borrower_user_id = ?');
    params.push(options.borrowerUserId);
  }
  if (options.onlyOverdue) {
    clauses.push("el.status = 'active' AND el.due_at < DATE_SUB(NOW(), INTERVAL ? HOUR)");
    params.push(options.graceHours || 0);
  }
  return {
    clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  };
}

export async function listLoans(filters = {}, pagination = { limit: 20, offset: 0 }, options = {}) {
  const { clause, params } = loanWhere(filters, options);
  return query(
    `SELECT ${LOAN_SELECT} ${LOAN_JOINS} ${clause}
      ORDER BY el.created_at DESC, el.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countLoans(filters = {}, options = {}) {
  const { clause, params } = loanWhere(filters, options);
  const row = await queryOne(`SELECT COUNT(*) AS total ${LOAN_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findLoanById(id, connection = pool, lock = false) {
  return connection
    .execute(`SELECT ${LOAN_SELECT} ${LOAN_JOINS} WHERE el.id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [id])
    .then(([rows]) => rows[0] || null);
}

export async function completeLoan(connection, id, data) {
  await connection.execute(
    `UPDATE equipment_loans
        SET status = ?, returned_at = ?, return_condition = ?, days_late = ?,
            estimated_fee = ?, notes = COALESCE(?, notes)
      WHERE id = ?`,
    [
      data.status || 'returned',
      data.returnedAt,
      data.returnCondition || null,
      data.daysLate || 0,
      data.estimatedFee || 0,
      data.notes || null,
      id
    ]
  );
}

export function assetLoanHistory(assetId, connection = pool) {
  return connection
    .execute(
      `SELECT el.id, el.issued_at, el.due_at, el.returned_at, el.status, el.days_late,
              el.estimated_fee, borrower.name AS borrower_name
         FROM equipment_loans el
         JOIN users borrower ON borrower.id = el.borrower_user_id
        WHERE el.asset_id = ?
        ORDER BY el.issued_at DESC, el.id DESC
        LIMIT 200`,
      [assetId]
    )
    .then(([rows]) => rows);
}
