import { pool } from '../db/pool.js';

const WISHLIST_SELECT = `w.id, w.member_id, w.book_id, w.created_at,
  b.title, b.author, b.isbn, b.cover_image_url, b.available_copies, b.total_copies, b.is_active,
  c.name AS category_name`;

const WISHLIST_JOINS = `FROM wishlists w
  JOIN books b ON b.id = w.book_id
  LEFT JOIN categories c ON c.id = b.category_id`;

export function findBook(bookId, connection = pool) {
  return connection.execute(
    `SELECT id, title, author, isbn, cover_image_url, available_copies, total_copies, is_active
       FROM books WHERE id = ? LIMIT 1`,
    [bookId]
  ).then(([rows]) => rows[0] || null);
}

export function findItem(memberId, bookId, connection = pool) {
  return connection.execute(
    'SELECT id, member_id, book_id, created_at FROM wishlists WHERE member_id = ? AND book_id = ? LIMIT 1',
    [memberId, bookId]
  ).then(([rows]) => rows[0] || null);
}

export function listWishlist(memberId, connection = pool) {
  return connection.execute(
    `SELECT ${WISHLIST_SELECT} ${WISHLIST_JOINS}
      WHERE w.member_id = ? ORDER BY w.created_at DESC, w.id DESC`,
    [memberId]
  ).then(([rows]) => rows);
}

export async function insertWishlist(connection, memberId, bookId) {
  const [result] = await connection.execute(
    'INSERT INTO wishlists (member_id, book_id) VALUES (?, ?)',
    [memberId, bookId]
  );
  return Number(result.insertId);
}

export async function removeWishlist(connection, memberId, bookId) {
  const [result] = await connection.execute(
    'DELETE FROM wishlists WHERE member_id = ? AND book_id = ?',
    [memberId, bookId]
  );
  return result.affectedRows > 0;
}

export function listAlerts(memberId, connection = pool) {
  return connection.execute(
    `SELECT a.id, a.wishlist_id, a.member_id, a.book_id, a.channel, a.status, a.sent_at, a.read_at,
            b.title, b.author, b.isbn, b.cover_image_url
       FROM wishlist_alerts a
       JOIN books b ON b.id = a.book_id
      WHERE a.member_id = ?
      ORDER BY a.sent_at DESC, a.id DESC
      LIMIT 100`,
    [memberId]
  ).then(([rows]) => rows);
}

export function wishlistsForBook(bookId, connection = pool) {
  return connection.execute(
    `SELECT w.id AS wishlist_id, w.member_id, m.user_id
       FROM wishlists w JOIN members m ON m.id = w.member_id
      WHERE w.book_id = ?`,
    [bookId]
  ).then(([rows]) => rows);
}

export async function recentInAppAlertExists(connection, wishlistId, bookId) {
  const [rows] = await connection.execute(
    `SELECT 1 AS found FROM wishlist_alerts
      WHERE wishlist_id = ? AND book_id = ? AND channel = 'in_app'
        AND sent_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
      LIMIT 1`,
    [wishlistId, bookId]
  );
  return rows.length > 0;
}

export async function insertAlert(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO wishlist_alerts (wishlist_id, member_id, book_id, channel, status)
     VALUES (?, ?, ?, 'in_app', 'sent')`,
    [data.wishlistId, data.memberId, data.bookId]
  );
  return Number(result.insertId);
}

export function wishlistedBooksWithStock(connection = pool) {
  return connection.execute(
    `SELECT DISTINCT b.id, b.title, b.available_copies
       FROM books b JOIN wishlists w ON w.book_id = b.id
      WHERE b.is_active = 1 AND b.available_copies > 0
      ORDER BY b.id ASC`
  ).then(([rows]) => rows);
}
