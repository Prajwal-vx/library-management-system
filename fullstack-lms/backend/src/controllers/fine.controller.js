import { asyncHandler } from '../utils/async-handler.js';
import { notFound } from '../utils/errors.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import { logAudit } from '../utils/audit.js';
import { toDbDateTime } from '../utils/dates.js';
import * as fineModel from '../models/fine.model.js';
import { accrueAllLateFines } from '../services/fine.service.js';
import { logStaffSensitiveRead, logStaffSensitiveReads } from '../utils/sensitive-access.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user.role);

function assertCanAccessFine(user, fine) {
  if (isStaff(user)) return;
  if (!user.member_id || Number(user.member_id) !== Number(fine.member_id)) {
    throw notFound('Fine not found');
  }
}

const filtersFrom = (query = {}) => ({
  q: query.q,
  status: query.status,
  from: query.from,
  to: query.to
});

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = filtersFrom(req.query);
  const memberId = isStaff(req.user) ? null : req.user.member_id;
  const [fines, total] = await Promise.all([
    fineModel.listFines(filters, { limit, offset }, memberId),
    fineModel.countFines(filters, memberId)
  ]);
  await logStaffSensitiveReads({
    user: req.user,
    rows: fines,
    recordType: 'fines',
    endpoint: req.originalUrl,
    reason: req.query.reason,
    ip: req.ip
  });
  sendSuccess(res, fines, 200, { pagination: buildPagination(page, limit, total) });
});

export const get = asyncHandler(async (req, res) => {
  const fine = await fineModel.findById(req.params.id);
  if (!fine) throw notFound('Fine not found');
  assertCanAccessFine(req.user, fine);
  await logStaffSensitiveRead({
    user: req.user,
    record: fine,
    recordType: 'fines',
    endpoint: req.originalUrl,
    reason: req.query.reason,
    ip: req.ip
  });
  sendSuccess(res, fine);
});

export const mine = asyncHandler(async (req, res) => {
  if (!req.user.member_id) return sendSuccess(res, []);
  const filters = filtersFrom(req.query);
  const fines = await fineModel.listFines(filters, { limit: 100, offset: 0 }, req.user.member_id);
  const totals = await fineModel.unpaidTotal(req.user.member_id);
  return sendSuccess(res, fines, 200, { totals });
});

export const pay = asyncHandler(async (req, res) => {
  const fine = await fineModel.findById(req.params.id);
  if (!fine) throw notFound('Fine not found');
  const paid = await fineModel.markPaid(req.params.id, req.body);
  if (!paid) {
    throw notFound('Fine is already paid or waived');
  }
  await logAudit({
    userId: req.user.id, action: 'FINE_PAID', entityType: 'fine', entityId: fine.id,
    details: { amount: fine.amount, reference: req.body.payment_reference }, ip: req.ip
  });
  sendSuccess(res, await fineModel.findById(fine.id));
});

export const waive = asyncHandler(async (req, res) => {
  const fine = await fineModel.findById(req.params.id);
  if (!fine) throw notFound('Fine not found');
  const waived = await fineModel.waiveFine(req.params.id, req.body.notes);
  if (!waived) throw notFound('Fine is already paid or waived');
  await logAudit({ userId: req.user.id, action: 'FINE_WAIVED', entityType: 'fine', entityId: fine.id, ip: req.ip });
  sendSuccess(res, await fineModel.findById(fine.id));
});

export const accrue = asyncHandler(async (req, res) => {
  const result = await accrueAllLateFines();
  await logAudit({ userId: req.user.id, action: 'FINES_ACCRUED', details: result, ip: req.ip });
  sendSuccess(res, result);
});
