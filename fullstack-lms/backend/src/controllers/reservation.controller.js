import { asyncHandler } from '../utils/async-handler.js';
import { badRequest, notFound } from '../utils/errors.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as reservationModel from '../models/reservation.model.js';
import * as reservationService from '../services/reservation.service.js';
import * as loanService from '../services/loan.service.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user.role);
const intOrUndefined = (value) => {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) && number > 0 ? number : undefined;
};

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const memberId = isStaff(req.user) ? null : req.user.member_id;
  const filters = { q: req.query.q, status: req.query.status, book_id: intOrUndefined(req.query.book_id) };
  const rows = await reservationModel.listReservations(filters, { limit, offset }, memberId);
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, rows.length) });
});

export const get = asyncHandler(async (req, res) => {
  const reservation = await reservationModel.findById(req.params.id);
  if (!reservation) throw notFound('Reservation not found');
  reservationService.assertCanManageReservation(req.user, reservation);
  sendSuccess(res, reservation);
});

export const create = asyncHandler(async (req, res) => {
  const memberId = isStaff(req.user) ? req.body.member_id : req.user.member_id;
  if (!memberId) throw badRequest('A member is required for this reservation');
  const reservation = await reservationService.createReservation({
    bookId: req.body.book_id,
    memberId,
    requestedBy: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, reservation, 201);
});

export const cancel = asyncHandler(async (req, res) => {
  const reservation = await reservationModel.findById(req.params.id);
  if (!reservation) throw notFound('Reservation not found');
  reservationService.assertCanManageReservation(req.user, reservation);
  sendSuccess(res, await reservationService.cancelReservation({ id: req.params.id, userId: req.user.id, ip: req.ip }));
});

export const fulfill = asyncHandler(async (req, res) => {
  sendSuccess(res, await loanService.fulfillReservation({
    reservationId: req.params.id,
    userId: req.user.id,
    ip: req.ip
  }), 201);
});

export const expire = asyncHandler(async (req, res) => {
  sendSuccess(res, await reservationService.expireReadyReservations());
});

export const mine = asyncHandler(async (req, res) => {
  if (!req.user.member_id) throw badRequest('Member profile not found');
  sendSuccess(res, await reservationModel.findByMember(req.user.member_id));
});
