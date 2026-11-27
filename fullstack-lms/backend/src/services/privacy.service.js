import { withTransaction } from '../db/pool.js';
import { badRequest, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { parsePagination } from '../utils/response.js';
import * as privacyModel from '../models/privacy.model.js';

const DAY_MS = 86_400_000;
const VISIBILITY_LEVELS = ['private', 'faculty', 'staff', 'everyone'];
const RETENTION_ACTIONS = ['keep', 'anonymize', 'delete'];
const SENSITIVE_TYPES = ['loans', 'fines', 'reviews', 'reading_history'];
const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);
const isAdmin = (user) => user?.role === 'admin';

function parseMoment(value, label) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw badRequest(`${label} is invalid`);
    return value;
  }
  const text = String(value ?? '');
  if (!text) throw badRequest(`${label} is required`);
  const mysqlLike = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text);
  const parsed = new Date(mysqlLike ? `${text.replace(' ', 'T')}Z` : text);
  if (Number.isNaN(parsed.getTime())) throw badRequest(`${label} is invalid`);
  return parsed;
}

/**
 * Pure retention decision. A record is kept until it reaches the configured
 * age; at the exact boundary it moves to the configured action. This helper
 * never deletes anything — an external scheduled job must enforce policies.
 */
export function evaluateRetention(recordDate, policy = {}, now = new Date()) {
  const recorded = parseMoment(recordDate, 'recordDate');
  const current = parseMoment(now, 'now');
  const retentionDays = Number(policy?.retention_days ?? policy?.retentionDays ?? 0);
  if (!Number.isFinite(retentionDays) || retentionDays < 0) {
    throw badRequest('retention_days must be a non-negative number');
  }
  const action = RETENTION_ACTIONS.includes(policy?.action) ? policy.action : 'keep';
  const ageDays = Math.max(0, Math.floor((current.getTime() - recorded.getTime()) / DAY_MS));
  const expired = ageDays >= retentionDays;
  return {
    action: expired ? action : 'keep',
    age_days: ageDays,
    retention_days: retentionDays,
    expired,
    evaluated_at: current.toISOString()
  };
}

export function canViewReadingHistory(visibility, role, isSelf = false) {
  if (isSelf) return true;
  const level = String(visibility || 'private').toLowerCase();
  if (level === 'everyone') return true;
  if (level === 'staff') return isStaff({ role });
  if (level === 'faculty') return ['admin', 'librarian', 'faculty'].includes(role);
  return false;
}

export async function getVisibility(memberId) {
  if (!memberId) throw badRequest('Member profile required');
  const row = await privacyModel.getVisibility(memberId);
  return row || { member_id: Number(memberId), visibility: 'private', notes: null, updated_at: null };
}

export function updateVisibility({ memberId, visibility, notes = null, userId, ip = null }) {
  if (!memberId) throw badRequest('Member profile required');
  if (!VISIBILITY_LEVELS.includes(visibility)) throw badRequest('Invalid visibility level');
  return withTransaction(async (connection) => {
    const row = await privacyModel.upsertVisibility(connection, { memberId, visibility, notes });
    await logAudit({
      connection,
      userId,
      action: 'READING_HISTORY_VISIBILITY_UPDATED',
      entityType: 'reading_history_visibility',
      entityId: memberId,
      details: { visibility },
      ip
    });
    return row;
  });
}

export function listPolicies() {
  return privacyModel.listPolicies();
}

export function createPolicy({ recordType, retentionDays, action, description = null, isActive = true, user, ip = null }) {
  if (!isAdmin(user)) throw forbidden('Only administrators can change retention policies');
  if (!recordType) throw badRequest('record_type is required');
  if (!RETENTION_ACTIONS.includes(action)) throw badRequest('Invalid retention action');
  return withTransaction(async (connection) => {
    const row = await privacyModel.upsertPolicy(connection, {
      recordType,
      retentionDays,
      action,
      description,
      isActive,
      userId: user.id
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'DATA_RETENTION_POLICY_SAVED',
      entityType: 'data_retention_policy',
      entityId: row?.id || null,
      details: { record_type: recordType, retention_days: retentionDays, action, is_active: isActive },
      ip
    });
    return row;
  });
}

export function createDeletionRequest({ memberId, requestedBy, scope, reason = null, user, ip = null }) {
  if (!memberId) throw badRequest('Member profile required');
  return withTransaction(async (connection) => {
    const id = await privacyModel.createDeletionRequest(connection, {
      memberId,
      requestedBy: requestedBy || user?.id || null,
      scope,
      reason
    });
    await logAudit({
      connection,
      userId: user?.id || null,
      action: 'DATA_DELETION_REQUEST_CREATED',
      entityType: 'data_deletion_request',
      entityId: id,
      details: { member_id: memberId, scope },
      ip
    });
    return privacyModel.findDeletionRequest(id, connection);
  });
}

export async function listDeletionRequests({ filters = {}, query = {}, user }) {
  const pagination = parsePagination(query);
  const memberId = isStaff(user) ? null : user?.member_id;
  if (!isStaff(user) && !memberId) throw badRequest('Member profile required');
  const [rows, total] = await Promise.all([
    privacyModel.listDeletionRequests(filters, pagination, memberId),
    privacyModel.countDeletionRequests(filters, memberId)
  ]);
  return { rows, total, pagination };
}

export function decideDeletionRequest({ id, decision, notes = null, scheduledFor = null, user, ip = null }) {
  if (!isAdmin(user)) throw forbidden('Only administrators can decide deletion requests');
  const statusMap = { approve: 'approved', reject: 'rejected', complete: 'completed' };
  const status = statusMap[decision];
  if (!status) throw badRequest('decision must be approve, reject or complete');
  const scheduled = scheduledFor ? new Date(scheduledFor).toISOString().slice(0, 19).replace('T', ' ') : null;
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM data_deletion_requests WHERE id = ? FOR UPDATE', [id]);
    const existing = await privacyModel.findDeletionRequest(id, connection);
    if (!existing) throw notFound('Deletion request not found');
    const row = await privacyModel.decideDeletionRequest(connection, id, {
      status,
      notes,
      userId: user.id,
      scheduledFor: scheduled
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'DATA_DELETION_REQUEST_DECIDED',
      entityType: 'data_deletion_request',
      entityId: id,
      details: {
        decision,
        previous_status: existing.status,
        enforcement: 'scheduled-job-required',
        records_purged: 0
      },
      ip
    });
    return { ...row, enforcement: 'scheduled-job-required', records_purged: 0 };
  });
}

/**
 * Logs an administrative/privileged read of another member's sensitive data.
 * Call this before returning loans, fines, reviews or reading history to a
 * staff user so that every access is attributable.
 */
export function logSensitiveAccess({
  actorUser, subjectMemberId, recordType, reason, accessType = 'read',
  endpoint = null, recordCount = 0, ip = null
}) {
  if (!isStaff(actorUser)) throw forbidden('Staff access required');
  if (!subjectMemberId) throw badRequest('subject member is required');
  if (!SENSITIVE_TYPES.includes(recordType)) throw badRequest('Invalid sensitive record type');
  if (!reason) throw badRequest('A reason is required for sensitive access');
  if (actorUser.member_id && Number(actorUser.member_id) === Number(subjectMemberId)) {
    throw badRequest('Use the self-service view for your own records');
  }
  return withTransaction(async (connection) => {
    const id = await privacyModel.insertSensitiveAccess(connection, {
      actorUserId: actorUser.id,
      subjectMemberId,
      recordType,
      accessType,
      endpoint,
      reason,
      recordCount,
      ip
    });
    await logAudit({
      connection,
      userId: actorUser.id,
      action: 'SENSITIVE_RECORD_ACCESSED',
      entityType: 'sensitive_access_log',
      entityId: id,
      details: { subject_member_id: subjectMemberId, record_type: recordType, access_type: accessType },
      ip
    });
    return privacyModel.findSensitiveAccess(id, connection);
  });
}

export async function listSensitiveAccess({ query = {}, user }) {
  if (!isAdmin(user)) throw forbidden('Only administrators can review sensitive access logs');
  const pagination = parsePagination(query);
  const filters = {
    subject_member_id: query.subject_member_id ? Number(query.subject_member_id) : null,
    actor_user_id: query.actor_user_id ? Number(query.actor_user_id) : null,
    record_type: query.record_type || null
  };
  const [rows, total] = await Promise.all([
    privacyModel.listSensitiveAccess(filters, pagination),
    privacyModel.countSensitiveAccess(filters)
  ]);
  return { rows, total, pagination };
}

export const PRIVACY_VISIBILITY_LEVELS = VISIBILITY_LEVELS;
