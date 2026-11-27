import { asyncHandler } from '../utils/async-handler.js';
import { badRequest } from '../utils/errors.js';
import { toDbDate } from '../utils/dates.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as studyService from '../services/study.service.js';

export const rooms = asyncHandler(async (req, res) => {
  const raw = req.query.date || req.query.from || null;
  const date = raw ? toDbDate(raw) : null;
  sendSuccess(res, await studyService.rooms(date));
});

export const availability = asyncHandler(async (req, res) => {
  sendSuccess(res, await studyService.availability(req.query.start_at, req.query.end_at));
});

export const mine = asyncHandler(async (req, res) => {
  if (!req.user.member_id) throw badRequest('Member profile required');
  sendSuccess(res, await studyService.myBookings(req.user.member_id));
});

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await studyService.listBookings(
    { status: req.query.status },
    { limit, offset }
  );
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const book = asyncHandler(async (req, res) => {
  const booking = await studyService.createBooking({
    seatId: req.body.seat_id,
    startAt: req.body.start_at,
    endAt: req.body.end_at,
    memberId: req.user.member_id,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, booking, 201);
});

export const checkIn = asyncHandler(async (req, res) => {
  const booking = await studyService.checkIn({
    id: req.params.id,
    notes: req.body.notes,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, booking);
});

export const cancel = asyncHandler(async (req, res) => {
  const booking = await studyService.cancel({ id: req.params.id, user: req.user, ip: req.ip });
  sendSuccess(res, booking);
});

export const release = asyncHandler(async (req, res) => {
  const booking = await studyService.release({ id: req.params.id, userId: req.user.id, ip: req.ip });
  sendSuccess(res, booking);
});

export const expire = asyncHandler(async (req, res) => {
  sendSuccess(res, await studyService.expire({ userId: req.user.id, ip: req.ip }));
});
