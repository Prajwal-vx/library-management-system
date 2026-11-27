import { pool, query, queryOne } from '../db/pool.js';

const USER_COLUMNS = `id, name, email, student_id, phone, password_hash, role, status,
                     token_version, last_login_at, created_at, updated_at`;

export function findByEmail(email) {
  return queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE email = ? LIMIT 1`, [email]);
}

export function findByIdentifier(identifier) {
  return queryOne(
    `SELECT ${USER_COLUMNS} FROM users WHERE email = ? OR student_id = ? LIMIT 1`,
    [identifier, identifier]
  );
}

export function findById(id) {
  return queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE id = ? LIMIT 1`, [id]);
}

export async function listUsers(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const where = [];
  const params = [];
  if (filters.role) {
    where.push('role = ?');
    params.push(filters.role);
  }
  if (filters.status) {
    where.push('status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    where.push('(name LIKE ? OR email LIKE ? OR student_id LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return query(
    `SELECT ${USER_COLUMNS} FROM users ${clause}
      ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countUsers(filters = {}) {
  const where = [];
  const params = [];
  if (filters.role) {
    where.push('role = ?');
    params.push(filters.role);
  }
  if (filters.status) {
    where.push('status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    where.push('(name LIKE ? OR email LIKE ? OR student_id LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const row = await queryOne(`SELECT COUNT(*) AS total FROM users ${clause}`, params);
  return Number(row?.total || 0);
}

export async function createUser(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO users (name, email, student_id, phone, password_hash, role, status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.name,
      data.email,
      data.student_id || null,
      data.phone || null,
      data.password_hash,
      data.role || 'member',
      data.status || 'active'
    ]
  );
  return result.insertId;
}

const EDITABLE = new Set(['name', 'email', 'student_id', 'phone', 'role', 'status']);

export async function updateUser(connection, id, data) {
  const entries = Object.entries(data).filter(([key, value]) => EDITABLE.has(key) && value !== undefined);
  if (!entries.length) return;
  const setSql = entries.map(([key]) => `${key} = ?`).join(', ');
  const values = entries.map(([key, value]) => (value === '' ? null : value));
  await connection.execute(`UPDATE users SET ${setSql} WHERE id = ?`, [...values, id]);
}

export async function updatePassword(connection, id, passwordHash) {
  await connection.execute(
    'UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?',
    [passwordHash, id]
  );
}

export async function incrementTokenVersion(connection, id) {
  await connection.execute('UPDATE users SET token_version = token_version + 1 WHERE id = ?', [id]);
}

export async function updateLastLogin(id) {
  await pool.execute('UPDATE users SET last_login_at = NOW() WHERE id = ?', [id]);
}
