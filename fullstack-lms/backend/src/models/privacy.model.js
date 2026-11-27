import { pool } from '../db/pool.js';

export function getVisibility(memberId, connection = pool) {
  return connection.execute(
    `SELECT member_id, visibility, notes, updated_at
       FROM reading_history_visibility WHERE member_id = ? LIMIT 1`,
    [memberId]
  ).then(([rows]) => rows[0] || null);
}

export async function upsertVisibility(connection, data) {
  await connection.execute(
    `INSERT INTO reading_history_visibility (member_id, visibility, notes)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE visibility = VALUES(visibility), notes = VALUES(notes)`,
    [data.memberId, data.visibility, data.notes || null]
  );
  return getVisibility(data.memberId, connection);
}

export function listPolicies(connection = pool) {
  return connection.execute(
    `SELECT id, record_type, retention_days, action, description, is_active, updated_at
       FROM data_retention_policies
      ORDER BY record_type ASC`
  ).then(([rows]) => rows);
}

export async function upsertPolicy(connection, data) {
  await connection.execute(
    `INSERT INTO data_retention_policies
       (record_type, retention_days, action, description, is_active, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       retention_days = VALUES(retention_days),
       action = VALUES(action),
       description = VALUES(description),
       is_active = VALUES(is_active)`,
    [
      data.recordType,
      data.retentionDays,
      data.action,
      data.description || null,
      data.isActive ? 1 : 0,
      data.userId
    ]
  );
  const [rows] = await connection.execute(
    `SELECT id, record_type, retention_days, action, description, is_active, updated_at
       FROM data_retention_policies WHERE record_type = ? LIMIT 1`,
    [data.recordType]
  );
  return rows[0] || null;
}

export async function createDeletionRequest(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO data_deletion_requests
       (member_id, requested_by_user_id, scope, reason)
     VALUES (?, ?, ?, ?)`,
    [data.memberId, data.requestedBy, data.scope, data.reason || null]
  );
  return result.insertId;
}

export function findDeletionRequest(id, connection = pool) {
  return connection.execute(
    `SELECT id, member_id, requested_by_user_id, scope, status, reason, decision_notes,
            decided_by_user_id, decided_at, scheduled_for, created_at, updated_at
       FROM data_deletion_requests WHERE id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

function deletionWhere(filters = {}, memberId = null) {
  const clauses = [];
  const params = [];
  if (memberId) {
    clauses.push('member_id = ?');
    params.push(memberId);
  }
  if (filters.status) {
    clauses.push('status = ?');
    params.push(filters.status);
  }
  if (filters.scope) {
    clauses.push('scope = ?');
    params.push(filters.scope);
  }
  return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export async function listDeletionRequests(filters = {}, pagination = { limit: 20, offset: 0 }, memberId = null) {
  const { clause, params } = deletionWhere(filters, memberId);
  const [rows] = await pool.execute(
    `SELECT id, member_id, requested_by_user_id, scope, status, reason, decision_notes,
            decided_by_user_id, decided_at, scheduled_for, created_at
       FROM data_deletion_requests ${clause}
      ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
  return rows;
}

export async function countDeletionRequests(filters = {}, memberId = null) {
  const { clause, params } = deletionWhere(filters, memberId);
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM data_deletion_requests ${clause}`,
    params
  );
  return Number(rows[0]?.total || 0);
}

export async function decideDeletionRequest(connection, id, data) {
  await connection.execute(
    `UPDATE data_deletion_requests
        SET status = ?, decision_notes = ?, decided_by_user_id = ?, decided_at = NOW(),
            scheduled_for = COALESCE(?, scheduled_for)
      WHERE id = ?`,
    [data.status, data.notes || null, data.userId, data.scheduledFor || null, id]
  );
  return findDeletionRequest(id, connection);
}

export async function insertSensitiveAccess(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO sensitive_access_logs
       (actor_user_id, subject_member_id, record_type, access_type, endpoint, reason, record_count, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.actorUserId,
      data.subjectMemberId,
      data.recordType,
      data.accessType || 'read',
      data.endpoint || null,
      data.reason,
      data.recordCount || 0,
      data.ip || null
    ]
  );
  return result.insertId;
}

export function findSensitiveAccess(id, connection = pool) {
  return connection.execute(
    `SELECT id, actor_user_id, subject_member_id, record_type, access_type, endpoint,
            reason, record_count, ip, created_at
       FROM sensitive_access_logs WHERE id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

function sensitiveWhere(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.subject_member_id) {
    clauses.push('subject_member_id = ?');
    params.push(filters.subject_member_id);
  }
  if (filters.actor_user_id) {
    clauses.push('actor_user_id = ?');
    params.push(filters.actor_user_id);
  }
  if (filters.record_type) {
    clauses.push('record_type = ?');
    params.push(filters.record_type);
  }
  return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export async function listSensitiveAccess(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = sensitiveWhere(filters);
  const [rows] = await pool.execute(
    `SELECT id, actor_user_id, subject_member_id, record_type, access_type, endpoint,
            reason, record_count, ip, created_at
       FROM sensitive_access_logs ${clause}
      ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
  return rows;
}

export async function countSensitiveAccess(filters = {}) {
  const { clause, params } = sensitiveWhere(filters);
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM sensitive_access_logs ${clause}`,
    params
  );
  return Number(rows[0]?.total || 0);
}
