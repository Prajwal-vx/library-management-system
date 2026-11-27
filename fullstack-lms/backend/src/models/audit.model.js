import { pool, query, queryOne } from '../db/pool.js';

const AUDIT_SELECT = `a.id, a.user_id, a.action, a.entity_type, a.entity_id,
  a.details, a.ip, a.created_at, u.name AS actor_name, u.email AS actor_email`;

const AUDIT_JOINS = `FROM audit_logs a
  LEFT JOIN users u ON u.id = a.user_id`;

export function parseDetails(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

const decorate = (row) => (row ? { ...row, details: parseDetails(row.details) } : null);

function buildWhere(filters = {}) {
  const where = [];
  const params = [];
  if (filters.q) {
    where.push('(a.action LIKE ? OR a.entity_type LIKE ? OR CAST(a.details AS CHAR) LIKE ? OR u.name LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like);
  }
  if (filters.action) {
    where.push('a.action LIKE ?');
    params.push(`%${filters.action}%`);
  }
  if (filters.entity_type) {
    where.push('a.entity_type LIKE ?');
    params.push(`%${filters.entity_type}%`);
  }
  if (filters.from) {
    where.push('a.created_at >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    where.push('a.created_at <= ?');
    params.push(filters.to);
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export async function listAuditLogs(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = buildWhere(filters);
  const rows = await query(
    `SELECT ${AUDIT_SELECT} ${AUDIT_JOINS} ${clause}
      ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
  return rows.map(decorate);
}

export async function countAuditLogs(filters = {}) {
  const { clause, params } = buildWhere(filters);
  const row = await queryOne(`SELECT COUNT(*) AS total ${AUDIT_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${AUDIT_SELECT} ${AUDIT_JOINS} WHERE a.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => decorate(rows[0] || null));
}
