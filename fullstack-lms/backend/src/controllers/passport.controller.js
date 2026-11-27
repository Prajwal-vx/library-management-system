import { asyncHandler } from '../utils/async-handler.js';
import { notFound } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';
import * as passportModel from '../models/passport.model.js';

export const book = asyncHandler(async (req, res) => {
  const bookId = req.params.id;
  const bookRow = await passportModel.findBookCover(bookId);
  if (!bookRow) throw notFound('Book not found');

  const [stats, copies] = await Promise.all([
    passportModel.findBookStats(bookId),
    passportModel.listCopyStats(bookId)
  ]);

  sendSuccess(res, {
    book: bookRow,
    stats: stats || {
      book_id: bookRow.id,
      title: bookRow.title,
      author: bookRow.author,
      readers: 0,
      total_loans: 0,
      total_days: 0,
      average_days: 0
    },
    copies
  });
});

export const copy = asyncHandler(async (req, res) => {
  const passport = await passportModel.findCopyStats(req.params.copyId);
  if (!passport) throw notFound('Copy not found');
  sendSuccess(res, passport);
});

export const popular = asyncHandler(async (req, res) => {
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
  sendSuccess(res, await passportModel.listPopularBooks(limit));
});
