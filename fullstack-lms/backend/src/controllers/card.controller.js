import { asyncHandler } from '../utils/async-handler.js';
import { badRequest } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';
import * as cardService from '../services/card.service.js';

export const me = asyncHandler(async (req, res) => {
  if (!req.user.member_id) throw badRequest('Member profile not found');
  sendSuccess(res, await cardService.getMyCard(req.user.member_id));
});

export const verify = asyncHandler(async (req, res) => {
  sendSuccess(res, await cardService.verifyCard(req.params.uuid));
});

export const regenerate = asyncHandler(async (req, res) => {
  const memberId = req.body.member_id || req.user.member_id;
  if (!memberId) throw badRequest('member_id is required');
  sendSuccess(res, await cardService.regenerate({ memberId, userId: req.user.id, ip: req.ip }));
});
