import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as kioskService from '../services/kiosk.service.js';

const listFilters = (query = {}) => ({
  status: query.status,
  transaction_type: query.transaction_type,
  terminal_id: query.terminal_id
});

export const terminals = asyncHandler(async (req, res) => {
  sendSuccess(res, await kioskService.listTerminals({ user: req.user }));
});

export const startSession = asyncHandler(async (req, res) => {
  const session = await kioskService.createSession({
    terminalId: req.body.terminal_id,
    terminalCode: req.body.terminal_code,
    notes: req.body.notes,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, session, 201);
});

export const closeSession = asyncHandler(async (req, res) => {
  const session = await kioskService.closeSession({
    sessionId: req.params.id,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, session);
});

export const issue = asyncHandler(async (req, res) => {
  const result = await kioskService.issueWithKiosk({
    sessionId: req.body.session_id,
    memberPayload: req.body.member_payload,
    bookPayload: req.body.book_payload,
    memberId: req.body.member_id,
    copyId: req.body.copy_id,
    rfidTag: req.body.rfid_tag,
    notes: req.body.notes,
    dueAt: req.body.due_at,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, result, 201);
});

export const returnBook = asyncHandler(async (req, res) => {
  const result = await kioskService.returnWithKiosk({
    sessionId: req.body.session_id,
    memberPayload: req.body.member_payload,
    bookPayload: req.body.book_payload,
    memberId: req.body.member_id,
    copyId: req.body.copy_id,
    rfidTag: req.body.rfid_tag,
    condition: req.body.condition || 'good',
    notes: req.body.notes,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, result);
});

export const transactions = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await kioskService.listTransactions({
    filters: listFilters(req.query),
    pagination: { limit, offset },
    user: req.user
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const errors = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await kioskService.listErrors({
    filters: { terminal_id: req.query.terminal_id },
    pagination: { limit, offset },
    user: req.user
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});
