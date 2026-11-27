import { pool, query, queryOne } from '../db/pool.js';

const RESOURCE_SELECT = `r.id, r.title, r.resource_type, r.author, r.description, r.language,
  r.identifier, r.category_id, r.publisher, r.published_year, r.cover_image_url,
  r.external_reference, r.metadata, r.status, r.created_by_user_id, r.created_at, r.updated_at,
  c.name AS category_name,
  l.id AS license_id, l.license_type, l.starts_at, l.expires_at, l.allowed_tiers,
  l.max_concurrent, l.requires_viewer, l.terms_url, l.is_active AS license_active`;

const RESOURCE_JOINS = `FROM digital_resources r
  LEFT JOIN categories c ON c.id = r.category_id
  LEFT JOIN digital_licenses l ON l.resource_id = r.id`;

function resourceFilters(filters = {}) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.resource_type) {
    where.push('r.resource_type = ?');
    params.push(filters.resource_type);
  }
  if (filters.category_id) {
    where.push('r.category_id = ?');
    params.push(filters.category_id);
  }
  if (filters.expiring) {
    where.push('l.expires_at IS NOT NULL AND l.expires_at <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)');
  }
  if (filters.q) {
    where.push('(r.title LIKE ? OR r.author LIKE ? OR r.identifier LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export async function listResources(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = resourceFilters(filters);
  return query(
    `SELECT ${RESOURCE_SELECT} ${RESOURCE_JOINS} ${clause}
      ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countResources(filters = {}) {
  const { clause, params } = resourceFilters(filters);
  const row = await queryOne(`SELECT COUNT(*) AS total ${RESOURCE_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findResource(id, connection = pool) {
  return connection.execute(
    `SELECT ${RESOURCE_SELECT} ${RESOURCE_JOINS} WHERE r.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function insertResource(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO digital_resources
       (title, resource_type, author, description, language, identifier, category_id,
        publisher, published_year, cover_image_url, external_reference, metadata,
        status, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title,
      data.resource_type || 'document',
      data.author || null,
      data.description || null,
      data.language || 'English',
      data.identifier || null,
      data.category_id || null,
      data.publisher || null,
      data.published_year || null,
      data.cover_image_url || null,
      data.external_reference || null,
      data.metadata ? JSON.stringify(data.metadata) : null,
      data.status || 'active',
      data.created_by_user_id
    ]
  );
  return result.insertId;
}

export function findLicense(resourceId, connection = pool) {
  return connection.execute(
    `SELECT id, resource_id, license_type, starts_at, expires_at, allowed_tiers,
            max_concurrent, requires_viewer, terms_url, notes, is_active
       FROM digital_licenses WHERE resource_id = ? LIMIT 1`,
    [resourceId]
  ).then(([rows]) => rows[0] || null);
}

export async function upsertLicense(connection, resourceId, data, userId) {
  await connection.execute(
    `INSERT INTO digital_licenses
       (resource_id, license_type, starts_at, expires_at, allowed_tiers,
        max_concurrent, requires_viewer, terms_url, notes, is_active, updated_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       license_type = VALUES(license_type),
       starts_at = VALUES(starts_at),
       expires_at = VALUES(expires_at),
       allowed_tiers = VALUES(allowed_tiers),
       max_concurrent = VALUES(max_concurrent),
       requires_viewer = VALUES(requires_viewer),
       terms_url = VALUES(terms_url),
       notes = VALUES(notes),
       is_active = VALUES(is_active),
       updated_by_user_id = VALUES(updated_by_user_id)`,
    [
      resourceId,
      data.license_type || 'subscription',
      data.starts_at || null,
      data.expires_at || null,
      data.allowed_tiers ? JSON.stringify(data.allowed_tiers) : null,
      data.max_concurrent ?? 1,
      data.requires_viewer === false ? 0 : 1,
      data.terms_url || null,
      data.notes || null,
      data.is_active === false ? 0 : 1,
      userId || null
    ]
  );
  return findLicense(resourceId, connection);
}

export async function insertGrant(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO digital_access_grants
       (resource_id, member_id, user_id, target_role, status, expires_at, granted_by_user_id, notes)
     VALUES (?, ?, ?, ?, 'active', ?, ?, ?)`,
    [
      data.resource_id,
      data.member_id || null,
      data.user_id || null,
      data.target_role || null,
      data.expires_at || null,
      data.granted_by_user_id,
      data.notes || null
    ]
  );
  return result.insertId;
}

export function listGrants(resourceId, connection = pool) {
  return connection.execute(
    `SELECT g.id, g.resource_id, g.member_id, g.user_id, g.target_role,
            g.status, g.expires_at, g.granted_by_user_id, g.notes, g.created_at,
            m.membership_no, u.name AS member_name
       FROM digital_access_grants g
       LEFT JOIN members m ON m.id = g.member_id
       LEFT JOIN users u ON u.id = m.user_id
      WHERE g.resource_id = ?
      ORDER BY g.created_at DESC, g.id DESC
      LIMIT 200`,
    [resourceId]
  ).then(([rows]) => rows);
}

export function findMemberContext(memberId, connection = pool) {
  return connection.execute(
    `SELECT m.id, m.status, m.trust_tier, u.status AS user_status
       FROM members m JOIN users u ON u.id = m.user_id
      WHERE m.id = ? LIMIT 1`,
    [memberId]
  ).then(([rows]) => rows[0] || null);
}

export function activeViewerSessions(resourceId, connection = pool) {
  return connection.execute(
    `SELECT id, user_id, expires_at, closed_at
       FROM digital_viewer_sessions
      WHERE resource_id = ? AND closed_at IS NULL AND expires_at > NOW()`,
    [resourceId]
  ).then(([rows]) => rows);
}

export function findActiveViewerSessionForUser(resourceId, userId, connection = pool) {
  return connection.execute(
    `SELECT id, resource_id, user_id, session_token_hash, expires_at, closed_at
       FROM digital_viewer_sessions
      WHERE resource_id = ? AND user_id = ? AND closed_at IS NULL AND expires_at > NOW()
      ORDER BY expires_at DESC LIMIT 1`,
    [resourceId, userId]
  ).then(([rows]) => rows[0] || null);
}

export function findViewerSessionByTokenHash(tokenHash, connection = pool) {
  return connection.execute(
    `SELECT id, resource_id, user_id, grant_id, session_token_hash, expires_at, closed_at, created_at
       FROM digital_viewer_sessions WHERE session_token_hash = ? LIMIT 1`,
    [tokenHash]
  ).then(([rows]) => rows[0] || null);
}

export function findViewerSessionById(id, connection = pool) {
  return connection.execute(
    `SELECT id, resource_id, user_id, grant_id, expires_at, closed_at, created_at
       FROM digital_viewer_sessions WHERE id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function rotateViewerSession(connection, id, { tokenHash, expiresAt, ip, userAgent }) {
  const [result] = await connection.execute(
    `UPDATE digital_viewer_sessions
        SET session_token_hash = ?, expires_at = ?, closed_at = NULL, ip = ?, user_agent = ?
      WHERE id = ? AND closed_at IS NULL`,
    [tokenHash, expiresAt, ip || null, userAgent || null, id]
  );
  return result.affectedRows > 0;
}

export async function insertViewerSession(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO digital_viewer_sessions
       (resource_id, user_id, grant_id, session_token_hash, expires_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.resource_id,
      data.user_id,
      data.grant_id || null,
      data.session_token_hash,
      data.expires_at,
      data.ip || null,
      data.user_agent || null
    ]
  );
  return result.insertId;
}

export async function closeViewerSession(connection, id, closedAt) {
  const [result] = await connection.execute(
    `UPDATE digital_viewer_sessions SET closed_at = ?
      WHERE id = ? AND closed_at IS NULL`,
    [closedAt, id]
  );
  return result.affectedRows > 0;
}
