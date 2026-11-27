import { pool, query } from '../db/pool.js';

const SHELF_SELECT = `s.id, s.name, s.code, s.floor, s.zone, s.aisle, s.map_row, s.map_col, s.description,
  COUNT(b.id) AS book_count, COALESCE(SUM(b.available_copies), 0) AS available_count`;

export function listShelves() {
  return query(
    `SELECT ${SHELF_SELECT}
       FROM shelves s
       LEFT JOIN books b ON b.shelf_id = s.id AND b.is_active = 1
      GROUP BY s.id, s.name, s.code, s.floor, s.zone, s.aisle, s.map_row, s.map_col, s.description
      ORDER BY s.floor IS NULL, s.floor, s.zone IS NULL, s.zone,
               s.aisle IS NULL, s.aisle, s.map_row IS NULL, s.map_row,
               s.map_col IS NULL, s.map_col, s.name, s.id`
  );
}

function buildSearchWhere(filters = {}) {
  const clauses = ['b.is_active = 1'];
  const params = [];
  if (filters.q) {
    clauses.push('(b.title LIKE ? OR b.author LIKE ? OR b.isbn LIKE ? OR b.tags LIKE ? OR b.description LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like, like);
  }
  if (filters.isbn) {
    clauses.push('b.isbn LIKE ?');
    params.push(`%${filters.isbn}%`);
  }
  if (filters.shelf_id) {
    clauses.push('b.shelf_id = ?');
    params.push(filters.shelf_id);
  }
  return { clause: `WHERE ${clauses.join(' AND ')}`, params };
}

export function searchBooks(filters = {}) {
  const { clause, params } = buildSearchWhere(filters);
  return query(
    `SELECT b.id, b.title, b.author, b.isbn, b.cover_image_url, b.shelf_id, b.shelf_location,
            b.shelf_row, b.shelf_level, b.available_copies, b.total_copies,
            s.name AS shelf_name, s.code AS shelf_code, s.floor, s.zone, s.aisle, s.map_row, s.map_col
       FROM books b
       LEFT JOIN shelves s ON s.id = b.shelf_id
       ${clause}
      ORDER BY b.title ASC, b.id ASC`,
    params
  );
}

export function findCopyLocation(copyId, connection = pool) {
  return connection.execute(
    `SELECT bc.id, bc.book_id, bc.barcode, bc.status, bc.shelf_row, bc.shelf_level, bc.condition_notes,
            b.title AS book_title, b.author AS book_author, b.isbn AS book_isbn,
            b.shelf_id, b.shelf_location, b.shelf_row AS book_shelf_row, b.shelf_level AS book_shelf_level,
            s.name AS shelf_name, s.code AS shelf_code, s.floor, s.zone, s.aisle, s.map_row, s.map_col,
            l.id AS loan_id, l.due_at AS borrower_due_at,
            m.id AS borrower_member_id, m.membership_no AS borrower_membership_no,
            u.name AS borrower_name, u.student_id AS borrower_student_id
       FROM book_copies bc
       JOIN books b ON b.id = bc.book_id
       LEFT JOIN shelves s ON s.id = b.shelf_id
       LEFT JOIN loans l ON l.copy_id = bc.id AND l.status = 'active' AND l.returned_at IS NULL
       LEFT JOIN members m ON m.id = l.member_id
       LEFT JOIN users u ON u.id = m.user_id
      WHERE bc.id = ? LIMIT 1`,
    [copyId]
  ).then(([rows]) => rows[0] || null);
}
