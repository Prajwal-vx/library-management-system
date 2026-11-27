import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import * as bookModel from '../models/book.model.js';
import * as reviewModel from '../models/review.model.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);

function assertCanModify(user, review) {
  if (isStaff(user)) return;
  if (!user?.member_id || Number(user.member_id) !== Number(review.member_id)) {
    throw forbidden('This review belongs to another member');
  }
}

export async function list({ filters, pagination, user }) {
  const staff = isStaff(user);
  const [rows, total] = await Promise.all([
    reviewModel.listReviews(filters, pagination, staff),
    reviewModel.countReviews(filters, staff)
  ]);
  return { rows, total };
}

export async function mine(memberId) {
  if (!memberId) throw badRequest('Member profile required');
  return reviewModel.listMine(memberId);
}

export async function forBook(bookId, user = null) {
  const book = await bookModel.findBookById(bookId);
  if (!book) throw notFound('Book not found');
  return reviewModel.listForBook(bookId, isStaff(user));
}

export async function popular(limit = 10) {
  return reviewModel.popularBooks(limit);
}

export function createReview({ bookId, loanId = null, rating, title = null, body, memberId, userId, ip = null }) {
  if (!memberId) throw badRequest('Member profile required');
  return withTransaction(async (connection) => {
    const book = await bookModel.findBookById(bookId, connection);
    if (!book) throw notFound('Book not found');

    const loan = loanId
      ? await reviewModel.findReturnedLoan(loanId, memberId, bookId, connection)
      : await reviewModel.latestReturnedLoan(memberId, bookId, connection);
    if (!loan) {
      throw conflict('Only a member who has returned this book can review it');
    }

    const existing = await connection.execute(
      'SELECT id FROM book_reviews WHERE book_id = ? AND member_id = ? LIMIT 1',
      [bookId, memberId]
    ).then(([rows]) => rows[0] || null);
    if (existing) throw conflict('You have already reviewed this book');

    const id = await reviewModel.create(connection, {
      bookId, memberId, loanId: loan.id, rating, title, body
    });
    await logAudit({
      connection,
      userId,
      action: 'REVIEW_CREATED',
      entityType: 'review',
      entityId: id,
      details: { bookId, memberId, loanId: loan.id, rating },
      ip
    });
    return reviewModel.findById(id, connection);
  });
}

export function updateReview({ id, rating, title = null, body, user, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM book_reviews WHERE id = ? FOR UPDATE', [id]);
    const review = await reviewModel.findById(id, connection);
    if (!review) throw notFound('Review not found');
    assertCanModify(user, review);

    await reviewModel.update(connection, id, { rating, title, body });
    await logAudit({
      connection,
      userId: user?.id || null,
      action: 'REVIEW_UPDATED',
      entityType: 'review',
      entityId: id,
      details: { rating },
      ip
    });
    return reviewModel.findById(id, connection);
  });
}

export function setReviewStatus({ id, status, decisionNotes = null, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM book_reviews WHERE id = ? FOR UPDATE', [id]);
    const review = await reviewModel.findById(id, connection);
    if (!review) throw notFound('Review not found');

    await reviewModel.setStatus(connection, id, status);
    await logAudit({
      connection,
      userId,
      action: 'REVIEW_STATUS_CHANGED',
      entityType: 'review',
      entityId: id,
      details: { status, previousStatus: review.status, decisionNotes },
      ip
    });
    return reviewModel.findById(id, connection);
  });
}

export function deleteReview({ id, user, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM book_reviews WHERE id = ? FOR UPDATE', [id]);
    const review = await reviewModel.findById(id, connection);
    if (!review) throw notFound('Review not found');
    assertCanModify(user, review);

    await reviewModel.remove(connection, id);
    await logAudit({
      connection,
      userId: user?.id || null,
      action: 'REVIEW_DELETED',
      entityType: 'review',
      entityId: id,
      details: { bookId: review.book_id, rating: review.rating },
      ip
    });
    return { id: Number(id) };
  });
}
