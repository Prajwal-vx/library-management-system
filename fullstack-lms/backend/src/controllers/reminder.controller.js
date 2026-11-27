import { asyncHandler } from '../utils/async-handler.js';
import { badRequest } from '../utils/errors.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as reminderService from '../services/reminder.service.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await reminderService.list({
    filters: { status: req.query.status },
    pagination: { limit, offset },
    user: req.user
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const due = asyncHandler(async (req, res) => {
  const { limit } = parsePagination(req.query);
  sendSuccess(res, await reminderService.due({ limit }));
});

export const generate = asyncHandler(async (req, res) => {
  sendSuccess(res, await reminderService.generate({ userId: req.user.id, ip: req.ip }));
});

export const send = asyncHandler(async (req, res) => {
  const reminder = await reminderService.sendReminder({ id: req.params.id, userId: req.user.id, ip: req.ip });
  sendSuccess(res, reminder);
});

export const skip = asyncHandler(async (req, res) => {
  if (!isStaff(req.user) && !req.user.member_id) throw badRequest('Member profile required');
  const reminder = await reminderService.skipReminder({ id: req.params.id, user: req.user, ip: req.ip });
  sendSuccess(res, reminder);
});

export const renew = asyncHandler(async (req, res) => {
  if (!req.user.member_id) throw badRequest('Member profile required');
  const loan = await reminderService.renewFromReminder({ id: req.params.id, user: req.user, ip: req.ip });
  sendSuccess(res, loan);
});
