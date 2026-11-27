import { asyncHandler } from '../utils/async-handler.js';
import { badRequest, notFound } from '../utils/errors.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import { getSettings } from '../services/settings.service.js';
import * as trustModel from '../models/trust.model.js';
import * as trustService from '../services/trust.service.js';

export const me = asyncHandler(async (req, res) => {
  if (!req.user.member_id) throw badRequest('Member profile required');
  sendSuccess(res, await trustService.getTrustOverview(req.user.member_id));
});

export const listMembers = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = { q: req.query.q, status: req.query.status };
  const [members, total, settings] = await Promise.all([
    trustModel.listTrustMembers(filters, { limit, offset }),
    trustModel.countTrustMembers(filters),
    getSettings()
  ]);

  const data = members.map((member) => ({
    ...member,
    limit: trustService.limitForTier(member.trust_tier, settings),
    borrow_limit: trustService.limitForTier(member.trust_tier, settings)
  }));
  sendSuccess(res, data, 200, { pagination: buildPagination(page, limit, total) });
});

export const getMember = asyncHandler(async (req, res) => {
  const member = await trustModel.findMemberTrust(req.params.memberId);
  if (!member) throw notFound('Member not found');
  sendSuccess(res, { ...member, ...(await trustService.getTrustOverview(member.id)) });
});

export const adjust = asyncHandler(async (req, res) => {
  const result = await trustService.adjustMemberTrust({
    memberId: req.params.memberId,
    pointsDelta: req.body.points_delta,
    reason: req.body.reason,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, result);
});

export const recalculate = asyncHandler(async (req, res) => {
  sendSuccess(res, await trustService.recalculateTrust());
});
