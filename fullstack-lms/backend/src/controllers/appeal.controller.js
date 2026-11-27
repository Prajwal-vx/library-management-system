import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as appealService from '../services/appeal.service.js';

const filtersFor = (query) => ({
  status: query.status,
  q: query.q,
  from: query.from,
  to: query.to
});

function paginationFor(query) {
  const { page, limit, offset } = parsePagination(query);
  return { page, limit, offset };
}

export const policy = asyncHandler(async (req, res) => {
  sendSuccess(res, await appealService.getPolicy());
});

export const renewals = asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginationFor(req.query);
  const { rows, total } = await appealService.listRenewalRows(
    filtersFor(req.query),
    { limit, offset },
    req.user
  );
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const createRenewal = asyncHandler(async (req, res) => {
  sendSuccess(res, await appealService.createRenewalRequest({
    loanId: req.body.loan_id,
    reason: req.body.reason || null,
    user: req.user,
    ip: req.ip
  }), 201);
});

export const fineAppeals = asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginationFor(req.query);
  const { rows, total } = await appealService.listFineAppealRows(
    filtersFor(req.query),
    { limit, offset },
    req.user
  );
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const createFineAppeal = asyncHandler(async (req, res) => {
  sendSuccess(res, await appealService.createFineAppeal({
    fineId: req.body.fine_id,
    reason: req.body.reason,
    user: req.user,
    ip: req.ip
  }), 201);
});

export const decideRenewal = asyncHandler(async (req, res) => {
  sendSuccess(res, await appealService.decideRenewalRequest({
    id: req.params.id,
    decision: req.body.decision,
    decisionNotes: req.body.decision_notes,
    actorRole: req.user.role,
    userId: req.user.id,
    ip: req.ip
  }));
});

export const decideFineAppeal = asyncHandler(async (req, res) => {
  sendSuccess(res, await appealService.decideFineAppeal({
    id: req.params.id,
    decision: req.body.decision,
    decisionNotes: req.body.decision_notes,
    relief: req.body.relief || 'uphold',
    adjustedAmount: req.body.adjusted_amount ?? null,
    actorRole: req.user.role,
    userId: req.user.id,
    ip: req.ip
  }));
});
