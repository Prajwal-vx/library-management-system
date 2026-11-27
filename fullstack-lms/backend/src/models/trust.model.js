import { pool, query, queryOne } from '../db/pool.js';

const TRUST_MEMBER_SELECT = `m.id, m.membership_no, m.status, m.membership_expires_at,
  m.trust_points, m.trust_tier, m.max_loans_override,
  u.name, u.email, u.student_id`;

function buildMemberWhere(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.status) {
    clauses.push('m.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    clauses.push('(u.name LIKE ? OR u.email LIKE ? OR u.student_id LIKE ? OR m.membership_no LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like);
  }
  return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

const TRUST_MEMBER_JOINS = 'FROM members m JOIN users u ON u.id = m.user_id';

export function findMemberTrust(memberId, connection = pool) {
  return connection.execute(
    `SELECT ${TRUST_MEMBER_SELECT} ${TRUST_MEMBER_JOINS} WHERE m.id = ? LIMIT 1`,
    [memberId]
  ).then(([rows]) => rows[0] || null);
}

export function listTrustMembers(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = buildMemberWhere(filters);
  return query(
    `SELECT ${TRUST_MEMBER_SELECT} ${TRUST_MEMBER_JOINS} ${clause}
      ORDER BY m.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countTrustMembers(filters = {}) {
  const { clause, params } = buildMemberWhere(filters);
  const row = await queryOne(`SELECT COUNT(*) AS total ${TRUST_MEMBER_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function listTrustEvents(memberId, limit = 10) {
  return query(
    `SELECT id, action, entity_type, entity_id, details, created_at
       FROM audit_logs
      WHERE action = 'TRUST_ADJUSTED' AND entity_type = 'member' AND entity_id = ?
      ORDER BY created_at DESC, id DESC LIMIT ?`,
    [memberId, limit]
  );
}

export async function updateTrustPoints(connection, memberId, points, tier) {
  const [result] = await connection.execute(
    'UPDATE members SET trust_points = ?, trust_tier = ? WHERE id = ?',
    [points, tier, memberId]
  );
  return result.affectedRows > 0;
}

export function returnedLoansForTrust(connection = pool) {
  return connection.execute(
    `SELECT l.id, l.member_id, l.due_at, l.returned_at, l.status, l.return_condition
       FROM loans l
      WHERE l.returned_at IS NOT NULL OR l.status = 'lost'
      ORDER BY l.id ASC`
  ).then(([rows]) => rows);
}

export function activeMemberTrustRows(connection = pool) {
  return connection.execute(
    'SELECT id, trust_points, trust_tier FROM members WHERE status = ? ORDER BY id ASC',
    ['active']
  ).then(([rows]) => rows);
}
