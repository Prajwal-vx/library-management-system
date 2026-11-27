import { asyncHandler } from '../utils/async-handler.js';
import { badRequest, notFound } from '../utils/errors.js';
import { withTransaction } from '../db/pool.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as loanModel from '../models/loan.model.js';
import * as waiverService from '../services/waiver.service.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);
const filtersFor = (query) => ({ status: query.status, q: query.q, from: query.from, to: query.to });

function memberIdFor(req) {
  if (!req.user.member_id) throw badRequest('Member profile required');
  return req.user.member_id;
}

export const index = asyncHandler(async (req, res) => {
  if (isStaff(req.user)) {
    const { page, limit, offset } = parsePagination(req.query);
    const { rows, total } = await waiverService.listRequestRows(filtersFor(req.query), { limit, offset });
    return sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
  }
  return sendSuccess(res, await waiverService.getMemberOverview(memberIdFor(req)));
});

export const credits = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const memberId = isStaff(req.user) ? null : memberIdFor(req);
  const { rows, total } = await waiverService.listCreditRows(filtersFor(req.query), { limit, offset }, memberId);
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const grantCredit = asyncHandler(async (req, res) => {
  sendSuccess(res, await waiverService.grantManualCredit({
    memberId: req.body.member_id,
    amount: req.body.amount,
    reason: req.body.reason || null,
    userId: req.user.id,
    ip: req.ip
  }), 201);
});

export const createRequest = asyncHandler(async (req, res) => {
  sendSuccess(res, await waiverService.createRequest({
    memberId: memberIdFor(req),
    amount: req.body.amount,
    reason: req.body.reason,
    fineId: req.body.fine_id || null,
    creditId: req.body.credit_id || null,
    userId: req.user.id,
    ip: req.ip
  }), 201);
});

export const decide = asyncHandler(async (req, res) => {
  sendSuccess(res, await waiverService.decideRequest({
    id: req.params.id,
    decision: req.body.decision,
    decisionNotes: req.body.decision_notes || null,
    userId: req.user.id,
    ip: req.ip
  }));
});

export const awardEarly = asyncHandler(async (req, res) => {
  const credit = await withTransaction(async (connection) => {
    const loan = await loanModel.findById(req.params.loanId, connection);
    if (!loan) throw notFound('Loan not found');
    return waiverService.awardEarlyReturnCredit(connection, loan);
  });
  sendSuccess(res, credit ? { awarded: true, credit } : { awarded: false, credit: null }, credit ? 201 : 200);
});
