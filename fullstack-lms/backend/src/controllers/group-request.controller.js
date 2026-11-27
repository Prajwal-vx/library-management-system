import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as groupRequestService from '../services/group-request.service.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = { status: req.query.status, q: req.query.q };
  const { rows, total } = await groupRequestService.listRequests(filters, { limit, offset });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const approve = asyncHandler(async (req, res) => {
  const result = await groupRequestService.approveRequest({
    id: req.params.id,
    notes: req.body.notes,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, result);
});

export const decline = asyncHandler(async (req, res) => {
  const request = await groupRequestService.declineRequest({
    id: req.params.id,
    notes: req.body.notes,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, request);
});

export const cancel = asyncHandler(async (req, res) => {
  const request = await groupRequestService.cancelRequest({
    id: req.params.id,
    actor: req.user,
    ip: req.ip
  });
  sendSuccess(res, request);
});
