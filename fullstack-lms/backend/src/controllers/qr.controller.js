import { asyncHandler } from '../utils/async-handler.js';
import { sendSuccess } from '../utils/response.js';
import * as qrService from '../services/qr.service.js';

export const code = asyncHandler(async (req, res) => {
  sendSuccess(res, await qrService.getCode(req.params.type, req.params.id, req.user));
});

export const resolve = asyncHandler(async (req, res) => {
  sendSuccess(res, await qrService.resolveAndLog(req.body.payload, {
    userId: req.user.id,
    action: req.body.action || 'verify'
  }));
});

export const issue = asyncHandler(async (req, res) => {
  sendSuccess(res, await qrService.issueByQr({
    memberPayload: req.body.member_payload,
    bookPayload: req.body.book_payload,
    notes: req.body.notes || null,
    dueAt: req.body.due_at || null,
    userId: req.user.id,
    ip: req.ip
  }), 201);
});

export const returnLoan = asyncHandler(async (req, res) => {
  sendSuccess(res, await qrService.returnByQr({
    memberPayload: req.body.member_payload,
    bookPayload: req.body.book_payload,
    condition: req.body.condition || 'good',
    notes: req.body.notes || null,
    userId: req.user.id,
    ip: req.ip
  }));
});
