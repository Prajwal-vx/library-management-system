import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as interlibraryService from '../services/interlibrary.service.js';

export const listInstitutions = asyncHandler(async (req, res) => {
  sendSuccess(res, await interlibraryService.listInstitutions());
});

export const createInstitution = asyncHandler(async (req, res) => {
  const institution = await interlibraryService.createInstitution({
    code: req.body.code,
    name: req.body.name,
    type: req.body.type,
    country: req.body.country,
    status: req.body.status,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, institution, 201);
});

export const listBranches = asyncHandler(async (req, res) => {
  sendSuccess(res, await interlibraryService.listBranches({ institution_id: req.query.institution_id }));
});

export const createBranch = asyncHandler(async (req, res) => {
  const branch = await interlibraryService.createBranch({
    institutionId: req.body.institution_id,
    code: req.body.code,
    name: req.body.name,
    address: req.body.address
  }, req.user, req.ip);
  sendSuccess(res, branch, 201);
});

export const listMemberships = asyncHandler(async (req, res) => {
  sendSuccess(res, await interlibraryService.listMemberships());
});

export const createMembership = asyncHandler(async (req, res) => {
  const membership = await interlibraryService.createMembership({
    institutionId: req.body.institution_id,
    consortiumName: req.body.consortium_name,
    membershipRole: req.body.membership_role,
    contactUserId: req.body.contact_user_id,
    joinedAt: req.body.joined_at,
    expiresAt: req.body.expires_at,
    status: req.body.status
  }, req.user, req.ip);
  sendSuccess(res, membership, 201);
});

export const listPolicies = asyncHandler(async (req, res) => {
  sendSuccess(res, await interlibraryService.listPolicies({ institution_id: req.query.institution_id }));
});

export const createPolicy = asyncHandler(async (req, res) => {
  const policy = await interlibraryService.createPolicy({
    institutionId: req.body.institution_id,
    consortiumName: req.body.consortium_name,
    allowedInstitutionId: req.body.allowed_institution_id,
    maxLoanDays: req.body.max_loan_days,
    maxItems: req.body.max_items,
    allowsTransfers: req.body.allows_transfers,
    requiresVerification: req.body.requires_verification,
    status: req.body.status
  }, req.user, req.ip);
  sendSuccess(res, policy, 201);
});

export const listRequests = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await interlibraryService.listRequests(
    {
      status: req.query.status,
      requesting_institution_id: req.query.requesting_institution_id,
      owning_institution_id: req.query.owning_institution_id
    },
    req.user,
    { limit, offset }
  );
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const createRequest = asyncHandler(async (req, res) => {
  const request = await interlibraryService.createRequest({
    bookId: req.body.book_id,
    owningBranchId: req.body.owning_branch_id,
    requestingBranchId: req.body.requesting_branch_id,
    loanDays: req.body.loan_period_days
  }, req.user, req.ip);
  sendSuccess(res, request, 201);
});

export const decide = asyncHandler(async (req, res) => {
  const request = await interlibraryService.decideRequest({
    id: req.params.id,
    decision: req.body.decision,
    notes: req.body.notes
  }, req.user, req.ip);
  sendSuccess(res, request);
});

export const transfer = asyncHandler(async (req, res) => {
  const request = await interlibraryService.transferRequest({
    id: req.params.id,
    trackingCode: req.body.tracking_code
  }, req.user, req.ip);
  sendSuccess(res, request);
});

export const returnResource = asyncHandler(async (req, res) => {
  sendSuccess(res, await interlibraryService.returnRequest({ id: req.params.id }, req.user, req.ip));
});
