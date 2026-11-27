import { pool, query, queryOne } from '../db/pool.js';

const COMMUNITY_SELECT = `c.id, c.member_id, c.title, c.author, c.isbn, c.condition_grade,
  c.listing_type, c.description, c.status, c.catalog_book_id, c.decision_notes,
  c.decided_by_user_id, c.decided_at, c.created_at, c.updated_at,
  u.name AS member_name, u.id AS member_user_id, m.membership_no,
  b.title AS catalog_book_title`;

const COMMUNITY_JOINS = `FROM community_books c
  JOIN members m ON m.id = c.member_id
  JOIN users u ON u.id = m.user_id
  LEFT JOIN books b ON b.id = c.catalog_book_id`;

function buildWhere(filters = {}, staff = false) {
  const clauses = [];
  const params = [];
  if (!staff) {
    clauses.push("c.status IN ('approved', 'declined', 'added_to_catalog')");
  }
  if (filters.status) {
    clauses.push('c.status = ?');
    params.push(filters.status);
  }
  if (filters.listing_type) {
    clauses.push('c.listing_type = ?');
    params.push(filters.listing_type);
  }
  if (filters.q) {
    clauses.push('(c.title LIKE ? OR c.author LIKE ? OR c.isbn LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export async function listCommunityBooks(filters = {}, pagination = { limit: 20, offset: 0 }, staff = false) {
  const { clause, params } = buildWhere(filters, staff);
  return query(
    `SELECT ${COMMUNITY_SELECT} ${COMMUNITY_JOINS} ${clause}
      ORDER BY c.created_at DESC, c.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countCommunityBooks(filters = {}, staff = false) {
  const { clause, params } = buildWhere(filters, staff);
  const row = await queryOne(`SELECT COUNT(*) AS total ${COMMUNITY_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${COMMUNITY_SELECT} ${COMMUNITY_JOINS} WHERE c.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function listMine(memberId) {
  return query(
    `SELECT ${COMMUNITY_SELECT} ${COMMUNITY_JOINS}
      WHERE c.member_id = ? ORDER BY c.created_at DESC, c.id DESC LIMIT 200`,
    [memberId]
  );
}

export async function create(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO community_books
       (member_id, title, author, isbn, condition_grade, listing_type, description, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
    [
      data.memberId,
      data.title,
      data.author,
      data.isbn || null,
      data.conditionGrade || 'good',
      data.listingType,
      data.description || null
    ]
  );
  return result.insertId;
}

export async function setDecision(connection, id, data) {
  const [result] = await connection.execute(
    `UPDATE community_books
        SET status = ?, decision_notes = ?, decided_by_user_id = ?, decided_at = NOW(),
            catalog_book_id = COALESCE(?, catalog_book_id)
      WHERE id = ?`,
    [data.status, data.notes || null, data.decidedBy || null, data.catalogBookId || null, id]
  );
  return result.affectedRows > 0;
}

export function findByIsbn(isbn, connection = pool) {
  return connection.execute(
    'SELECT id FROM books WHERE isbn = ? LIMIT 1',
    [isbn]
  ).then(([rows]) => rows[0] || null);
}

export function firstCategory(connection = pool) {
  return connection.execute(
    'SELECT id FROM categories ORDER BY id ASC LIMIT 1'
  ).then(([rows]) => rows[0] || null);
}

export async function insertCatalogBook(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO books
       (title, author, isbn, category_id, shelf_id, tags, price, pages,
        total_copies, available_copies, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 0, 0, 1, 0, 1)`,
    [data.title, data.author, data.isbn, data.categoryId || null, data.shelfId || null, data.tags || null]
  );
  return result.insertId;
}

export async function insertCopy(connection, bookId, barcode, conditionGrade = 'good') {
  const [result] = await connection.execute(
    `INSERT INTO book_copies (book_id, barcode, status, condition_grade, acquired_at)
      VALUES (?, ?, 'available', ?, CURDATE())`,
    [bookId, barcode, conditionGrade]
  );
  return result.insertId;
}

export async function insertDonationCredit(connection, memberId, amount, relatedId, createdBy) {
  const [result] = await connection.execute(
    `INSERT INTO fine_waiver_credits
       (member_id, source, amount, reason, related_id, created_by_user_id)
      VALUES (?, 'donation', ?, 'Waiver credit for an approved book donation', ?, ?)`,
    [memberId, amount, relatedId, createdBy || null]
  );
  return result.insertId;
}
