import { pool, query, queryOne } from '../db/pool.js';

const BOOK_SELECT = `b.id, b.title, b.author, b.isbn, b.category_id, b.publisher_id, b.shelf_id,
  b.shelf_location, b.shelf_row, b.shelf_level, b.cover_image_url, b.pages, b.price, b.tags,
  b.description, b.reading_level, b.language, b.total_copies, b.available_copies, b.is_active,
  b.created_at, b.updated_at, c.name AS category_name, p.name AS publisher_name,
  s.name AS shelf_name, s.code AS shelf_code, s.floor, s.zone, s.aisle`;

const BOOK_JOINS = `FROM books b
  LEFT JOIN categories c ON c.id = b.category_id
  LEFT JOIN publishers p ON p.id = b.publisher_id
  LEFT JOIN shelves s ON s.id = b.shelf_id`;

function buildWhere(filters = {}) {
  const clauses = ['b.is_active = 1'];
  const params = [];
  if (filters.q) {
    clauses.push('(b.title LIKE ? OR b.author LIKE ? OR b.isbn LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  if (filters.author) {
    clauses.push('b.author LIKE ?');
    params.push(`%${filters.author}%`);
  }
  if (filters.isbn) {
    clauses.push('b.isbn LIKE ?');
    params.push(`%${filters.isbn}%`);
  }
  if (filters.category) {
    clauses.push('c.name LIKE ?');
    params.push(`%${filters.category}%`);
  }
  if (filters.available === true || filters.available === 'true' || filters.available === '1') {
    clauses.push('b.available_copies > 0');
  } else if (filters.available === false || filters.available === 'false' || filters.available === '0') {
    clauses.push('b.available_copies = 0');
  }
  return { clause: `WHERE ${clauses.join(' AND ')}`, params };
}

export async function listBooks(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = buildWhere(filters);
  return query(
    `SELECT ${BOOK_SELECT} ${BOOK_JOINS} ${clause}
      ORDER BY b.created_at DESC, b.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countBooks(filters = {}) {
  const { clause, params } = buildWhere(filters);
  const row = await queryOne(`SELECT COUNT(*) AS total ${BOOK_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findBookById(id, connection = pool) {
  return connection.execute(
    `SELECT ${BOOK_SELECT} ${BOOK_JOINS} WHERE b.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function listCopies(bookId, connection = pool) {
  return connection.execute(
    `SELECT id, book_id, barcode, status, shelf_row, shelf_level, condition_notes, acquired_at, created_at
       FROM book_copies WHERE book_id = ? ORDER BY id`,
    [bookId]
  ).then(([rows]) => rows);
}

export async function findCopyById(copyId, connection = pool) {
  const [rows] = await connection.execute(
    'SELECT id, book_id, barcode, status, shelf_row, shelf_level, condition_notes FROM book_copies WHERE id = ? LIMIT 1',
    [copyId]
  );
  return rows[0] || null;
}

export async function findAvailableCopy(bookId, connection = pool, lock = false) {
  const [rows] = await connection.execute(
    `SELECT id, book_id, barcode, status FROM book_copies
      WHERE book_id = ? AND status = 'available' ORDER BY id LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [bookId]
  );
  return rows[0] || null;
}

export async function countCopies(bookId, connection = pool) {
  const [rows] = await connection.execute(
    'SELECT COUNT(*) AS total FROM book_copies WHERE book_id = ?',
    [bookId]
  );
  return Number(rows[0]?.total || 0);
}

export async function createBook(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO books (title, author, isbn, category_id, publisher_id, shelf_id,
                        shelf_location, shelf_row, shelf_level, cover_image_url, pages, price,
                        tags, description, reading_level, language, total_copies, available_copies)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    [
      data.title,
      data.author,
      data.isbn,
      data.category_id || null,
      data.publisher_id || null,
      data.shelf_id || null,
      data.shelf_location || null,
      data.shelf_row || null,
      data.shelf_level || null,
      data.cover_image_url || null,
      data.pages || null,
      data.price || null,
      data.tags || null,
      data.description || null,
      data.reading_level || null,
      data.language || 'English',
      data.total_copies
    ]
  );
  return result.insertId;
}

const BOOK_EDITABLE = new Set([
  'title', 'author', 'isbn', 'category_id', 'publisher_id', 'shelf_id',
  'shelf_location', 'shelf_row', 'shelf_level', 'cover_image_url', 'pages', 'price',
  'tags', 'description', 'reading_level', 'language', 'total_copies', 'is_active'
]);

export async function updateBook(connection, id, data) {
  const entries = Object.entries(data).filter(([key, value]) => BOOK_EDITABLE.has(key) && value !== undefined);
  if (!entries.length) return;
  const setSql = entries.map(([key]) => `${key} = ?`).join(', ');
  await connection.execute(`UPDATE books SET ${setSql} WHERE id = ?`, [...entries.map(([, value]) => value), id]);
}

export async function insertCopies(connection, bookId, barcodes) {
  if (!barcodes.length) return;
  const rows = barcodes.map((barcode) => [bookId, barcode, 'available', null]);
  await connection.query(
    'INSERT INTO book_copies (book_id, barcode, status, acquired_at) VALUES ?',
    [rows]
  );
}

export async function updateCopy(connection, copyId, data) {
  const entries = Object.entries(data).filter(([key, value]) =>
    ['barcode', 'status', 'shelf_row', 'shelf_level', 'condition_notes'].includes(key) && value !== undefined
  );
  if (!entries.length) return;
  await connection.execute(
    `UPDATE book_copies SET ${entries.map(([key]) => `${key} = ?`).join(', ')} WHERE id = ?`,
    [...entries.map(([, value]) => value), copyId]
  );
}

export async function deleteCopy(connection, copyId) {
  await connection.execute('DELETE FROM book_copies WHERE id = ?', [copyId]);
}
