import { asyncHandler } from '../utils/async-handler.js';
import { badRequest } from '../utils/errors.js';
import { buildPagination, parsePagination, sendMessage, sendSuccess } from '../utils/response.js';
import * as reviewService from '../services/review.service.js';
import { logStaffSensitiveReads } from '../utils/sensitive-access.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = {
    book_id: req.query.book_id,
    member_id: req.query.member_id,
    status: req.query.status
  };
  const { rows, total } = await reviewService.list({ filters, pagination: { limit, offset }, user: req.user });
  await logStaffSensitiveReads({
    user: req.user,
    rows,
    recordType: 'reviews',
    endpoint: req.originalUrl,
    reason: req.query.reason,
    ip: req.ip
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const mine = asyncHandler(async (req, res) => {
  sendSuccess(res, await reviewService.mine(req.user.member_id));
});

export const popular = asyncHandler(async (req, res) => {
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
  sendSuccess(res, await reviewService.popular(limit));
});

export const byBook = asyncHandler(async (req, res) => {
  const bookId = Number(req.params.bookId);
  if (!Number.isInteger(bookId) || bookId < 1) throw badRequest('bookId must be a positive integer');
  const rows = await reviewService.forBook(bookId, req.user);
  await logStaffSensitiveReads({
    user: req.user,
    rows,
    recordType: 'reviews',
    endpoint: req.originalUrl,
    reason: req.query.reason,
    ip: req.ip
  });
  sendSuccess(res, rows);
});

export const create = asyncHandler(async (req, res) => {
  const review = await reviewService.createReview({
    bookId: req.body.book_id,
    loanId: req.body.loan_id,
    rating: req.body.rating,
    title: req.body.title,
    body: req.body.body,
    memberId: req.user.member_id,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, review, 201);
});

export const update = asyncHandler(async (req, res) => {
  const review = await reviewService.updateReview({
    id: req.params.id,
    rating: req.body.rating,
    title: req.body.title,
    body: req.body.body,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, review);
});

export const setStatus = asyncHandler(async (req, res) => {
  const review = await reviewService.setReviewStatus({
    id: req.params.id,
    status: req.body.status,
    decisionNotes: req.body.decision_notes,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, review);
});

export const remove = asyncHandler(async (req, res) => {
  await reviewService.deleteReview({ id: req.params.id, user: req.user, ip: req.ip });
  sendMessage(res, 'Review removed');
});
