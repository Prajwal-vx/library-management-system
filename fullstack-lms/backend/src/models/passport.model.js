import { query, queryOne } from '../db/pool.js';

export function findBookCover(bookId) {
  return queryOne(
    'SELECT id, title, author, cover_image_url FROM books WHERE id = ? LIMIT 1',
    [bookId]
  );
}

export function findBookStats(bookId) {
  return queryOne('SELECT * FROM v_book_passport WHERE book_id = ? LIMIT 1', [bookId]);
}

export function listCopyStats(bookId) {
  return query(
    `SELECT * FROM v_copy_passport WHERE book_id = ? ORDER BY total_loans DESC, copy_id ASC`,
    [bookId]
  );
}

export function findCopyStats(copyId) {
  return queryOne(
    `SELECT cp.*, bc.status, bc.shelf_row, bc.shelf_level, bc.condition_notes,
            s.name AS shelf_name, s.code AS shelf_code
       FROM v_copy_passport cp
       JOIN book_copies bc ON bc.id = cp.copy_id
       LEFT JOIN books b ON b.id = cp.book_id
       LEFT JOIN shelves s ON s.id = b.shelf_id
      WHERE cp.copy_id = ? LIMIT 1`,
    [copyId]
  );
}

export function listPopularBooks(limit = 10) {
  return query(
    `SELECT * FROM v_book_passport
      ORDER BY total_loans DESC, readers DESC, book_id ASC
      LIMIT ?`,
    [limit]
  );
}
