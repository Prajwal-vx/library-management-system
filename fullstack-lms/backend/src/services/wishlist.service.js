import { pool, withTransaction } from '../db/pool.js';
import { conflict, notFound } from '../utils/errors.js';
import { notifyUsers } from './notification.service.js';
import * as wishlistModel from '../models/wishlist.model.js';

function formatItem(row) {
  return {
    ...row,
    id: Number(row.id),
    member_id: Number(row.member_id),
    book_id: Number(row.book_id),
    total_copies: Number(row.total_copies || 0),
    available_copies: Number(row.available_copies || 0),
    is_active: Boolean(row.is_active),
    is_available: Number(row.available_copies || 0) > 0
  };
}

export async function listWishlist(memberId) {
  const rows = await wishlistModel.listWishlist(memberId);
  return rows.map(formatItem);
}

export function addWishlist(memberId, bookId) {
  return withTransaction(async (connection) => {
    const book = await wishlistModel.findBook(bookId, connection);
    if (!book) throw notFound('Book not found');
    if (!book.is_active) throw conflict('This book is retired and cannot be wishlisted');

    const existing = await wishlistModel.findItem(memberId, bookId, connection);
    if (existing) throw conflict('This book is already in your wishlist');

    const id = await wishlistModel.insertWishlist(connection, memberId, bookId);
    return {
      id,
      member_id: Number(memberId),
      book_id: Number(bookId),
      title: book.title,
      author: book.author,
      available_copies: Number(book.available_copies || 0),
      is_available: Number(book.available_copies || 0) > 0
    };
  });
}

export async function removeWishlist(memberId, bookId) {
  const existing = await wishlistModel.findItem(memberId, bookId);
  if (!existing) throw conflict('This book is not in your wishlist');
  await wishlistModel.removeWishlist(pool, memberId, bookId);
  return { removed: true, book_id: Number(bookId) };
}

export async function listAlerts(memberId) {
  const rows = await wishlistModel.listAlerts(memberId);
  return rows.map((row) => ({
    ...row,
    id: Number(row.id),
    wishlist_id: Number(row.wishlist_id),
    member_id: Number(row.member_id),
    book_id: Number(row.book_id)
  }));
}

/**
 * Notify every member who wishlisted a book that now has stock.
 * `loanId` is accepted for callers firing alerts from circulation events;
 * deduplication is handled by the 24-hour in_app alert check.
 *
 * @param {object} connection transaction connection
 * @param {number} bookId
 * @param {number|null} loanId
 * @returns {Promise<number>} number of new alerts created
 */
export async function createAvailabilityAlerts(connection, bookId, loanId = null) {
  const book = await wishlistModel.findBook(bookId, connection);
  if (!book || !book.is_active || Number(book.available_copies || 0) <= 0) return 0;

  const wishlists = await wishlistModel.wishlistsForBook(bookId, connection);
  if (!wishlists.length) return 0;

  const userIds = [];
  let created = 0;
  for (const wishlist of wishlists) {
    const alreadyAlerted = await wishlistModel.recentInAppAlertExists(
      connection,
      wishlist.wishlist_id,
      bookId
    );
    if (alreadyAlerted) continue;

    await wishlistModel.insertAlert(connection, {
      wishlistId: wishlist.wishlist_id,
      memberId: wishlist.member_id,
      bookId
    });
    userIds.push(wishlist.user_id);
    created += 1;
  }

  if (created > 0) {
    await notifyUsers(connection, userIds, {
      title: 'Wishlisted book is available',
      body: `"${book.title}" is now available to borrow.`,
      type: 'wishlist',
      relatedEntityType: 'book',
      relatedEntityId: Number(bookId)
    });
  }

  return created;
}

export function checkAvailability() {
  return withTransaction(async (connection) => {
    const books = await wishlistModel.wishlistedBooksWithStock(connection);
    let alertsCreated = 0;
    for (const book of books) {
      alertsCreated += await createAvailabilityAlerts(connection, book.id);
    }
    return { checked: books.length, alerts_created: alertsCreated };
  });
}
