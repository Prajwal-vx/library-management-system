import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, sendSuccess } from '../utils/response.js';
import * as privacyService from '../services/privacy.service.js';

export const visibility = asyncHandler(async (req, res) => {
  sendSuccess(res, await privacyService.getVisibility(req.user.member_id));
});

export const updateVisibility = asyncHandler(async (req, res) => {
  const row = await privacyService.updateVisibility({
    memberId: req.user.member_id,
    visibility: req.body.visibility,
    notes: req.body.notes || null,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, row);
});

export const policies = asyncHandler(async (req, res) => {
  sendSuccess(res, {
    policies: await privacyService.listPolicies(),
    enforcement: 'Retention actions are advisory; a scheduled enforcement job is required.'
  });
});

export const createPolicy = asyncHandler(async (req, res) => {
  const policy = await privacyService.createPolicy({
    recordType: req.body.record_type,
    retentionDays: req.body.retention_days,
    action: req.body.action,
    description: req.body.description,
    isActive: req.body.is_active !== false,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, policy, 201);
});

export const createDeletionRequest = asyncHandler(async (req, res) => {
  const request = await privacyService.createDeletionRequest({
    memberId: req.user.member_id,
    requestedBy: req.user.id,
    scope: req.body.scope,
    reason: req.body.reason,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, request, 201);
});

export const deletionRequests = asyncHandler(async (req, res) => {
  const { rows, total, pagination } = await privacyService.listDeletionRequests({
    filters: { status: req.query.status || null, scope: req.query.scope || null },
    query: req.query,
    user: req.user
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(pagination.page, pagination.limit, total) });
});

export const decideDeletionRequest = asyncHandler(async (req, res) => {
  const result = await privacyService.decideDeletionRequest({
    id: req.params.id,
    decision: req.body.decision,
    notes: req.body.notes,
    scheduledFor: req.body.scheduled_for || null,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, result);
});

export const sensitiveAccess = asyncHandler(async (req, res) => {
  const log = await privacyService.logSensitiveAccess({
    actorUser: req.user,
    subjectMemberId: req.body.member_id,
    recordType: req.body.record_type,
    reason: req.body.reason,
    accessType: req.body.access_type || 'read',
    endpoint: req.body.endpoint || null,
    recordCount: req.body.record_count || 0,
    ip: req.ip
  });
  sendSuccess(res, log, 201);
});

export const sensitiveAccessLog = asyncHandler(async (req, res) => {
  const { rows, total, pagination } = await privacyService.listSensitiveAccess({ query: req.query, user: req.user });
  sendSuccess(res, rows, 200, { pagination: buildPagination(pagination.page, pagination.limit, total) });
});
