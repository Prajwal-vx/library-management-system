import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as conditionService from '../services/condition.service.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = { status: req.query.status, q: req.query.q };
  const { rows, total } = await conditionService.listConditions(filters, { limit, offset });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const detail = asyncHandler(async (req, res) => {
  sendSuccess(res, await conditionService.getCopyDetail(req.params.copyId));
});

export const log = asyncHandler(async (req, res) => {
  sendSuccess(res, await conditionService.logCondition({
    copyId: req.body.copy_id,
    loanId: req.body.loan_id || null,
    stage: req.body.stage,
    grade: req.body.condition_grade,
    notes: req.body.notes || null,
    userId: req.user.id,
    ip: req.ip
  }), 201);
});

export const flags = asyncHandler(async (req, res) => {
  sendSuccess(res, await conditionService.updateFlags({
    copyId: req.params.copyId,
    needsRepair: req.body.needs_repair,
    needsReplacement: req.body.needs_replacement,
    grade: req.body.condition_grade,
    notes: req.body.notes,
    userId: req.user.id,
    ip: req.ip
  }));
});

export const repair = asyncHandler(async (req, res) => {
  sendSuccess(res, await conditionService.markRepaired({
    copyId: req.params.copyId,
    notes: req.body.notes || null,
    userId: req.user.id,
    ip: req.ip
  }));
});
