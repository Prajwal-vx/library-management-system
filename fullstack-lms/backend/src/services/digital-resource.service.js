import { createHash, randomBytes } from 'node:crypto';
import { withTransaction } from '../db/pool.js';
import { logAudit } from '../utils/audit.js';
import { toDbDateTime } from '../utils/dates.js';
import { badRequest, forbidden, notFound } from '../utils/errors.js';
import { isStaffRole } from '../middleware/roles.js';
import * as resourceModel from '../models/digital-resource.model.js';

const DEFAULT_TIERS = ['staff', 'faculty', 'new', 'trusted', 'gold', 'platinum'];
const GRANT_ROLES = ['all', 'admin', 'librarian', 'faculty', 'member'];

function parseMoment(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (value === null || value === undefined || value === '') return null;
  const text = String(value);
  let normalized;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) normalized = `${text}T23:59:59Z`;
  else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)) normalized = `${text.replace(' ', 'T')}Z`;
  else normalized = /(Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text}Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Pure access decision. `grants` must already be scoped to the requesting
 * user; each grant may carry a `tier` used for membership-tier checks.
 */
export function evaluateDigitalAccess(resource, license, grants, activeSessions, now = new Date()) {
  const moment = parseMoment(now) || new Date();
  const deny = (code, reason, extra = {}) => ({
    allowed: false,
    code,
    reason,
    checkedAt: moment.toISOString(),
    ...extra
  });

  if (!resource || typeof resource !== 'object') {
    return deny('RESOURCE_NOT_FOUND', 'Digital resource was not found');
  }
  if (String(resource.status || 'active').toLowerCase() === 'archived') {
    return deny('RESOURCE_ARCHIVED', 'This digital resource has been archived');
  }
  if (!license || typeof license !== 'object') {
    return deny('LICENSE_NOT_CONFIGURED', 'No licence has been recorded for this resource');
  }
  if (license.is_active === false || license.is_active === 0 || license.is_active === '0') {
    return deny('LICENSE_INACTIVE', 'The licence for this resource is inactive');
  }

  const startsAt = parseMoment(license.starts_at);
  if (startsAt && startsAt.getTime() > moment.getTime()) {
    return deny('LICENSE_NOT_STARTED', 'The licence period has not started yet');
  }
  const expiresAt = parseMoment(license.expires_at);
  if (expiresAt && expiresAt.getTime() < moment.getTime()) {
    return deny('LICENSE_EXPIRED', 'The licence for this resource has expired');
  }

  const nowMs = moment.getTime();
  const usableGrants = (Array.isArray(grants) ? grants : []).filter((grant) => {
    if (!grant || typeof grant !== 'object') return false;
    if (grant.status && grant.status !== 'active') return false;
    if (grant.revoked_at) return false;
    const grantExpiry = parseMoment(grant.expires_at);
    return !grantExpiry || grantExpiry.getTime() > nowMs;
  });
  if (!usableGrants.length) {
    return deny('NO_ACCESS_GRANT', 'Your account has no access grant for this resource');
  }

  const allowedTiers = (() => {
    const raw = license.allowed_tiers;
    let tiers = raw;
    if (typeof raw === 'string') {
      try {
        tiers = JSON.parse(raw);
      } catch {
        tiers = raw.split(',');
      }
    }
    return Array.isArray(tiers) && tiers.length
      ? tiers.map((tier) => String(tier).trim().toLowerCase()).filter(Boolean)
      : DEFAULT_TIERS;
  })();
  const userTiers = new Set(
    usableGrants
      .map((grant) => String(grant.tier || '').trim().toLowerCase())
      .filter(Boolean)
  );
  if (userTiers.size && ![...userTiers].some((tier) => allowedTiers.includes(tier))) {
    return deny('MEMBERSHIP_TIER_NOT_ALLOWED', 'Your membership tier is not covered by this licence', {
      allowedTiers,
      userTiers: [...userTiers]
    });
  }

  const sessions = (Array.isArray(activeSessions) ? activeSessions : []).filter((session) => {
    if (!session || typeof session !== 'object' || session.closed_at) return false;
    const sessionExpiry = parseMoment(session.expires_at);
    return !sessionExpiry || sessionExpiry.getTime() > nowMs;
  });
  const parsedLimit = Number.parseInt(license.max_concurrent ?? 1, 10);
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 1;
  const concurrent = { active: sessions.length, limit };
  if (sessions.length >= limit) {
    return deny(
      'CONCURRENT_LIMIT_REACHED',
      `The licence allows only ${limit} simultaneous viewer session${limit === 1 ? '' : 's'}`,
      { concurrent, allowedTiers, expiresAt: license.expires_at || null, requiresViewer: license.requires_viewer !== false }
    );
  }

  return {
    allowed: true,
    code: null,
    reason: null,
    checkedAt: moment.toISOString(),
    concurrent,
    allowedTiers,
    expiresAt: license.expires_at || null,
    requiresViewer: license.requires_viewer !== false
  };
}

function tokenHash(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

function viewerTtlMs() {
  const minutes = Number.parseInt(process.env.VIEWER_SESSION_TTL_MINUTES || '10', 10);
  return Math.min(60, Math.max(1, Number.isFinite(minutes) ? minutes : 10)) * 60_000;
}

function safeMetadata(resource) {
  return {
    id: resource.id,
    title: resource.title,
    resource_type: resource.resource_type,
    author: resource.author || null,
    description: resource.description || null,
    language: resource.language || null,
    identifier: resource.identifier || null,
    publisher: resource.publisher || null,
    published_year: resource.published_year || null,
    category_name: resource.category_name || null,
    cover_image_url: resource.cover_image_url || null
  };
}

function viewerDescriptor(resource, license, sessionId, token, expiresAt) {
  return {
    session_id: sessionId,
    token,
    expires_at: expiresAt,
    viewer_url: `/digital-resources/${resource.id}/viewer?token=${encodeURIComponent(token)}`,
    mode: 'metadata-only',
    content_delivery: 'external-licensed-store-required',
    notice: 'This library records licence metadata only. Actual document delivery requires an external licensed store or publisher viewer, which is not configured here.',
    metadata: safeMetadata(resource),
    license: {
      terms_url: license?.terms_url || null,
      expires_at: license?.expires_at || null,
      max_concurrent: license?.max_concurrent ?? 1
    }
  };
}

async function accessContext(user) {
  if (isStaffRole(user.role)) {
    return { tiers: ['staff'], grants: [], memberId: user.member_id || null, member: null };
  }
  if (user.role === 'faculty') {
    return { tiers: ['faculty'], grants: [], memberId: user.member_id || null, member: null };
  }
  const member = user.member_id
    ? await resourceModel.findMemberContext(user.member_id)
    : null;
  return {
    tiers: member ? [member.trust_tier || 'new'] : [],
    grants: [],
    memberId: member?.id || user.member_id || null,
    member
  };
}

function scopedGrants(grants, user, context, now) {
  const nowMs = now.getTime();
  return grants
    .filter((grant) => {
      if (grant.status && grant.status !== 'active') return false;
      if (grant.expires_at) {
        const expiry = parseMoment(grant.expires_at);
        if (expiry && expiry.getTime() <= nowMs) return false;
      }
      if (grant.member_id && context.memberId && Number(grant.member_id) === Number(context.memberId)) return true;
      if (grant.user_id && Number(grant.user_id) === Number(user.id)) return true;
      if (grant.target_role && ['all', user.role].includes(grant.target_role)) return true;
      return false;
    })
    .map((grant) => ({ ...grant, tier: grant.tier || context.tiers[0] || null }));
}

async function buildAccess(resource, license, user, now = new Date()) {
  const context = await accessContext(user);
  const tier = context.tiers[0] || null;
  const contextGrants = context.tiers.length
    ? [{
      id: null,
      kind: 'context',
      status: context.member && context.member.status !== 'active' ? 'revoked' : 'active',
      tier
    }]
    : [];
  const dbGrants = await resourceModel.listGrants(resource.id);
  const grants = [...contextGrants, ...scopedGrants(dbGrants, user, context, now)];
  const sessions = await resourceModel.activeViewerSessions(resource.id);
  const decision = evaluateDigitalAccess(resource, license, grants, sessions, now);
  return { grants, sessions, decision, context };
}

export async function listResources({ filters = {}, pagination = {} } = {}) {
  const [rows, total] = await Promise.all([
    resourceModel.listResources(filters, pagination),
    resourceModel.countResources(filters)
  ]);
  return { rows, total };
}

export async function getResourceDetail({ resourceId, user }) {
  const resource = await resourceModel.findResource(resourceId);
  if (!resource) throw notFound('Digital resource not found');
  const license = await resourceModel.findLicense(resourceId);
  const { grants, decision } = await buildAccess(resource, license, user);
  return {
    ...resource,
    license: license || null,
    grants: isStaffRole(user.role) ? grants : [],
    access: {
      allowed: decision.allowed,
      code: decision.code,
      reason: decision.reason,
      concurrent: decision.concurrent || null,
      expires_at: license?.expires_at || null
    }
  };
}

export async function createResource({ data, user, ip }) {
  const resourceId = await withTransaction(async (connection) => {
    const id = await resourceModel.insertResource(connection, {
      ...data,
      created_by_user_id: user.id
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'DIGITAL_RESOURCE_CREATED',
      entityType: 'digital_resource',
      entityId: id,
      details: { title: data.title, resourceType: data.resource_type },
      ip
    });
    return id;
  });
  return getResourceDetail({ resourceId, user });
}

export async function saveLicense({ resourceId, data, user, ip }) {
  const license = await withTransaction(async (connection) => {
    const resource = await resourceModel.findResource(resourceId, connection);
    if (!resource) throw notFound('Digital resource not found');
    const saved = await resourceModel.upsertLicense(connection, resourceId, data, user.id);
    await logAudit({
      connection,
      userId: user.id,
      action: 'DIGITAL_LICENSE_SAVED',
      entityType: 'digital_resource',
      entityId: resourceId,
      details: {
        expiresAt: data.expires_at || null,
        maxConcurrent: data.max_concurrent ?? 1,
        allowedTiers: data.allowed_tiers || null
      },
      ip
    });
    return saved;
  });
  return license;
}

export async function createGrant({ resourceId, data, user, ip }) {
  const grantId = await withTransaction(async (connection) => {
    const resource = await resourceModel.findResource(resourceId, connection);
    if (!resource) throw notFound('Digital resource not found');
    const id = await resourceModel.insertGrant(connection, {
      resource_id: resourceId,
      member_id: data.member_id || null,
      user_id: data.user_id || null,
      target_role: data.target_role && data.target_role !== 'none' ? data.target_role : null,
      expires_at: data.expires_at || null,
      granted_by_user_id: user.id,
      notes: data.notes || null
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'DIGITAL_ACCESS_GRANTED',
      entityType: 'digital_access_grant',
      entityId: id,
      details: {
        resourceId,
        memberId: data.member_id || null,
        userId: data.user_id || null,
        role: data.target_role || null
      },
      ip
    });
    return id;
  });
  return { id: grantId, resource_id: resourceId, ...data };
}

export async function openViewer({ resourceId, token, user, ip = null, userAgent = null }) {
  if (token) {
    const session = await resourceModel.findViewerSessionByTokenHash(tokenHash(token));
    if (!session || Number(session.resource_id) !== Number(resourceId)) {
      throw badRequest('Invalid viewer session token');
    }
    if (session.closed_at) throw badRequest('This viewer session has been closed');
    if (!session.expires_at || parseMoment(session.expires_at).getTime() <= Date.now()) {
      throw badRequest('This viewer session has expired');
    }
    if (!isStaffRole(user.role) && Number(session.user_id) !== Number(user.id)) {
      throw forbidden('This viewer session belongs to another user');
    }
    const resource = await resourceModel.findResource(resourceId);
    if (!resource) throw notFound('Digital resource not found');
    const license = await resourceModel.findLicense(resourceId);
    return viewerDescriptor(resource, license, session.id, String(token), session.expires_at);
  }

  const rawToken = randomBytes(32).toString('hex');
  const expiresAt = toDbDateTime(new Date(Date.now() + viewerTtlMs()));

  const sessionId = await withTransaction(async (connection) => {
    const resource = await resourceModel.findResource(resourceId, connection);
    if (!resource) throw notFound('Digital resource not found');
    const license = await resourceModel.findLicense(resourceId, connection);
    const now = new Date();
    const context = await accessContext(user);
    const contextGrants = context.tiers.length
      ? [{ id: null, status: context.member && context.member.status !== 'active' ? 'revoked' : 'active', tier: context.tiers[0] }]
      : [];
    const dbGrants = await resourceModel.listGrants(resourceId, connection);
    const grants = [...contextGrants, ...scopedGrants(dbGrants, user, context, now)];

    const existing = await resourceModel.findActiveViewerSessionForUser(resourceId, user.id, connection);
    const sessions = (await resourceModel.activeViewerSessions(resourceId, connection))
      .filter((session) => Number(session.id) !== Number(existing?.id));
    const decision = evaluateDigitalAccess(resource, license, grants, sessions, now);
    if (!decision.allowed) {
      const error = badRequest(decision.reason);
      error.accessCode = decision.code;
      throw error;
    }

    const grantId = grants.find((grant) => grant.id)?.id || null;
    let id;
    if (existing) {
      const rotated = await resourceModel.rotateViewerSession(connection, existing.id, {
        tokenHash: tokenHash(rawToken),
        expiresAt,
        ip,
        userAgent
      });
      if (!rotated) {
        id = await resourceModel.insertViewerSession(connection, {
          resource_id: resourceId,
          user_id: user.id,
          grant_id: grantId,
          session_token_hash: tokenHash(rawToken),
          expires_at: expiresAt,
          ip,
          user_agent: userAgent
        });
      } else {
        id = existing.id;
      }
    } else {
      id = await resourceModel.insertViewerSession(connection, {
        resource_id: resourceId,
        user_id: user.id,
        grant_id: grantId,
        session_token_hash: tokenHash(rawToken),
        expires_at: expiresAt,
        ip,
        user_agent: userAgent
      });
    }

    await logAudit({
      connection,
      userId: user.id,
      action: existing ? 'DIGITAL_VIEWER_SESSION_ROTATED' : 'DIGITAL_VIEWER_SESSION_OPENED',
      entityType: 'digital_viewer_session',
      entityId: id,
      details: { resourceId, expiresAt },
      ip
    });
    return id;
  });

  const resource = await resourceModel.findResource(resourceId);
  const license = await resourceModel.findLicense(resourceId);
  return viewerDescriptor(resource, license, sessionId, rawToken, expiresAt);
}

export async function closeViewer({ sessionId, user, ip }) {
  const session = await resourceModel.findViewerSessionById(sessionId);
  if (!session) throw notFound('Viewer session not found');
  if (!isStaffRole(user.role) && Number(session.user_id) !== Number(user.id)) {
    throw forbidden('This viewer session belongs to another user');
  }
  const closedAt = toDbDateTime(new Date());
  await withTransaction(async (connection) => {
    await resourceModel.closeViewerSession(connection, sessionId, closedAt);
    await logAudit({
      connection,
      userId: user.id,
      action: 'DIGITAL_VIEWER_SESSION_CLOSED',
      entityType: 'digital_viewer_session',
      entityId: sessionId,
      details: { resourceId: session.resource_id },
      ip
    });
  });
  return { id: sessionId, closed_at: closedAt };
}
