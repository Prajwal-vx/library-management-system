import { asyncHandler } from '../utils/async-handler.js';
import { badRequest } from '../utils/errors.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as lostService from '../services/lost.service.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = { status: req.query.status, reason: req.query.reason, q: req.query.q };
  const { rows, total } = await lostService.listReports(filters, { limit, offset });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const mine = asyncHandler(async (req, res) => {
  if (!req.user.member_id) throw badRequest('Member profile not found');
  sendSuccess(res, await lostService.mine(req.user.member_id));
});

export const create = asyncHandler(async (req, res) => {
  const report = await lostService.createReport({
    loanId: req.body.loan_id,
    copyId: req.body.copy_id,
    reason: req.body.reason,
    details: req.body.details,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, report, 201);
});

export const get = asyncHandler(async (req, res) => {
  sendSuccess(res, await lostService.getReportForUser(req.params.id, req.user));
});

export const resolve = asyncHandler(async (req, res) => {
  const report = await lostService.resolveReport({
    id: req.params.id,
    resolution: req.body.resolution,
    notes: req.body.notes,
    amount: req.body.amount,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, report);
});

export const complete = asyncHandler(async (req, res) => {
  const report = await lostService.completeReport({ id: req.params.id, userId: req.user.id, ip: req.ip });
  sendSuccess(res, report);
});
