import { asyncHandler } from '../utils/async-handler.js';
import { badRequest, notFound } from '../utils/errors.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as loanModel from '../models/loan.model.js';
import * as loanService from '../services/loan.service.js';
import { logStaffSensitiveRead, logStaffSensitiveReads } from '../utils/sensitive-access.js';

const intOrUndefined = (value) => {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) && number > 0 ? number : undefined;
};

const filtersFrom = (query = {}) => ({
  q: query.q,
  status: query.status,
  overdue: query.overdue,
  member_id: intOrUndefined(query.member_id),
  book_id: intOrUndefined(query.book_id)
});

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = filtersFrom(req.query);
  const [loans, total] = await Promise.all([
    loanModel.listLoans(filters, { limit, offset }),
    loanModel.countLoans(filters)
  ]);
  await logStaffSensitiveReads({
    user: req.user,
    rows: loans,
    recordType: 'loans',
    endpoint: req.originalUrl,
    reason: req.query.reason,
    ip: req.ip
  });
  sendSuccess(res, loans, 200, { pagination: buildPagination(page, limit, total) });
});

export const get = asyncHandler(async (req, res) => {
  const loan = await loanModel.findById(req.params.id);
  if (!loan) throw notFound('Loan not found');
  loanService.assertCanAccessLoan(req.user, loan);
  await logStaffSensitiveRead({
    user: req.user,
    record: loan,
    recordType: 'loans',
    endpoint: req.originalUrl,
    reason: req.query.reason,
    ip: req.ip
  });
  sendSuccess(res, loan);
});

export const issue = asyncHandler(async (req, res) => {
  const loan = await loanService.issueLoan({
    memberId: req.body.member_id,
    bookId: req.body.book_id,
    copyId: req.body.copy_id,
    dueAt: req.body.due_at,
    notes: req.body.notes,
    issueCondition: req.body.issue_condition || 'good',
    issuedBy: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, loan, 201);
});

export const returnLoan = asyncHandler(async (req, res) => {
  const result = await loanService.returnLoan({
    loanId: req.params.id,
    condition: req.body.return_condition || 'good',
    returnConditionGrade: req.body.return_condition_grade || null,
    notes: req.body.notes,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, result);
});

export const renew = asyncHandler(async (req, res) => {
  const loan = await loanModel.findById(req.params.id);
  if (!loan) throw notFound('Loan not found');
  loanService.assertCanAccessLoan(req.user, loan);
  if (req.user.role === 'member' && !req.user.member_id) {
    throw badRequest('Member profile not found');
  }
  const updated = await loanService.renewLoan({
    loanId: req.params.id,
    notes: req.body.notes,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, updated);
});

export const mine = asyncHandler(async (req, res) => {
  if (!req.user.member_id) throw badRequest('Member profile not found');
  sendSuccess(res, await loanModel.findByMember(req.user.member_id, req.query.status));
});
