import { asyncHandler } from '../utils/async-handler.js';
import { badRequest } from '../utils/errors.js';
import { buildPagination, parsePagination, sendMessage, sendSuccess } from '../utils/response.js';
import * as requestModel from '../models/request.model.js';
import * as requestService from '../services/request.service.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user.role);

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const staff = isStaff(req.user);
  const filters = { status: req.query.status, q: req.query.q, sort: req.query.sort };
  const memberId = staff ? null : req.user.member_id;
  const [requests, total] = await Promise.all([
    requestModel.listRequests(filters, { limit, offset }, {
      viewerMemberId: req.user.member_id,
      memberId
    }),
    requestModel.countRequests(filters, memberId)
  ]);
  sendSuccess(res, requests, 200, { pagination: buildPagination(page, limit, total) });
});

export const toBuy = asyncHandler(async (req, res) => {
  sendSuccess(res, await requestModel.toBuy(50, req.user.member_id));
});

export const create = asyncHandler(async (req, res) => {
  if (!req.user.member_id) throw badRequest('Member profile not found');
  const request = await requestService.createRequest({
    memberId: req.user.member_id,
    title: req.body.title,
    author: req.body.author,
    isbn: req.body.isbn,
    reason: req.body.reason,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, request, 201);
});

export const vote = asyncHandler(async (req, res) => {
  const result = await requestService.toggleVote({
    requestId: req.params.id,
    memberId: req.user.member_id,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, result);
});

export const decide = asyncHandler(async (req, res) => {
  const request = await requestService.decideRequest({
    id: req.params.id,
    status: req.body.status,
    notes: req.body.notes,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, request);
});

export const remove = asyncHandler(async (req, res) => {
  await requestService.deleteRequest({ id: req.params.id, user: req.user, ip: req.ip });
  sendMessage(res, 'Book request removed');
});
