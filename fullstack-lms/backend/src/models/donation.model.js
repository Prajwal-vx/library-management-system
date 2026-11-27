import { pool } from '../db/pool.js';

const OFFER_SELECT = `o.id, o.member_id, o.community_book_id, o.offer_type, o.title, o.author,
  o.isbn, o.condition_grade, o.description, o.status, o.decision_notes,
  o.decided_by_user_id, o.decided_at, o.created_at, o.updated_at,
  u.name AS member_name, m.membership_no`;

const OFFER_JOINS = `FROM donation_offers o
  JOIN members m ON m.id = o.member_id
  JOIN users u ON u.id = m.user_id`;

function offerWhere(filters = {}, memberId = null) {
  const clauses = [];
  const params = [];
  if (memberId) {
    clauses.push('o.member_id = ?');
    params.push(memberId);
  }
  if (filters.status) {
    clauses.push('o.status = ?');
    params.push(filters.status);
  }
  if (filters.offer_type) {
    clauses.push('o.offer_type = ?');
    params.push(filters.offer_type);
  }
  if (filters.q) {
    clauses.push('(o.title LIKE ? OR o.author LIKE ? OR o.isbn LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export async function listOffers(filters = {}, pagination = { limit: 20, offset: 0 }, memberId = null) {
  const { clause, params } = offerWhere(filters, memberId);
  const [rows] = await pool.execute(
    `SELECT ${OFFER_SELECT} ${OFFER_JOINS} ${clause}
      ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
  return rows;
}

export async function countOffers(filters = {}, memberId = null) {
  const { clause, params } = offerWhere(filters, memberId);
  const [rows] = await pool.execute(`SELECT COUNT(*) AS total ${OFFER_JOINS} ${clause}`, params);
  return Number(rows[0]?.total || 0);
}

export function findOffer(id, connection = pool) {
  return connection.execute(
    `SELECT ${OFFER_SELECT} ${OFFER_JOINS} WHERE o.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function findCommunityBook(id, connection = pool) {
  return connection.execute(
    `SELECT id, member_id, title, author, isbn, condition_grade, listing_type, status
       FROM community_books WHERE id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function createOffer(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO donation_offers
       (member_id, community_book_id, offer_type, title, author, isbn, condition_grade, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.memberId,
      data.communityBookId || null,
      data.offerType || 'donation',
      data.title,
      data.author,
      data.isbn || null,
      data.conditionGrade || 'good',
      data.description || null
    ]
  );
  return result.insertId;
}

export function latestInspection(offerId, connection = pool) {
  return connection.execute(
    `SELECT id, offer_id, inspected_by_user_id, condition_grade, recommendation,
            condition_notes, inspected_at
       FROM donation_inspections
      WHERE offer_id = ?
      ORDER BY inspected_at DESC, id DESC LIMIT 1`,
    [offerId]
  ).then(([rows]) => rows[0] || null);
}

export async function createInspection(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO donation_inspections
       (offer_id, inspected_by_user_id, condition_grade, recommendation, condition_notes)
     VALUES (?, ?, ?, ?, ?)`,
    [data.offerId, data.inspectedBy, data.conditionGrade, data.recommendation, data.notes || null]
  );
  const status = data.recommendation === 'needs_repair' ? 'needs_repair' : 'inspected';
  await connection.execute('UPDATE donation_offers SET status = ? WHERE id = ?', [status, data.offerId]);
  return result.insertId;
}

export async function listInspections(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const clauses = [];
  const params = [];
  if (filters.recommendation) {
    clauses.push('i.recommendation = ?');
    params.push(filters.recommendation);
  }
  if (filters.offer_id) {
    clauses.push('i.offer_id = ?');
    params.push(filters.offer_id);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const [rows] = await pool.execute(
    `SELECT i.id, i.offer_id, i.condition_grade, i.recommendation, i.condition_notes,
            i.inspected_at, u.name AS inspected_by_name, o.title AS offer_title
       FROM donation_inspections i
       JOIN users u ON u.id = i.inspected_by_user_id
       JOIN donation_offers o ON o.id = i.offer_id
       ${where}
      ORDER BY i.inspected_at DESC, i.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
  return rows;
}

export async function countInspections(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.recommendation) {
    clauses.push('i.recommendation = ?');
    params.push(filters.recommendation);
  }
  if (filters.offer_id) {
    clauses.push('i.offer_id = ?');
    params.push(filters.offer_id);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total FROM donation_inspections i ${where}`,
    params
  );
  return Number(rows[0]?.total || 0);
}

export async function setDecision(connection, id, data) {
  await connection.execute(
    `UPDATE donation_offers
        SET status = ?, decision_notes = ?, decided_by_user_id = ?, decided_at = NOW()
      WHERE id = ?`,
    [data.status, data.notes || null, data.userId, id]
  );
  return findOffer(id, connection);
}

export function findBookByIsbn(isbn, connection = pool) {
  return connection.execute('SELECT id FROM books WHERE isbn = ? LIMIT 1', [isbn])
    .then(([rows]) => rows[0] || null);
}

export function firstCategory(connection = pool) {
  return connection.execute('SELECT id FROM categories ORDER BY id ASC LIMIT 1')
    .then(([rows]) => rows[0] || null);
}

export async function insertCatalogBook(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO books
       (title, author, isbn, category_id, shelf_id, tags, price, pages,
        total_copies, available_copies, is_active, source)
     VALUES (?, ?, ?, ?, ?, ?, 0, 0, 1, 0, 1, ?)`,
    [
      data.title,
      data.author,
      data.isbn,
      data.categoryId || null,
      data.shelfId || null,
      data.tags || null,
      data.source
    ]
  );
  return result.insertId;
}

export async function insertCopy(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO book_copies (book_id, barcode, status, condition_grade, source, acquired_at)
     VALUES (?, ?, 'available', ?, ?, CURDATE())`,
    [data.bookId, data.barcode, data.conditionGrade || 'good', data.source]
  );
  return result.insertId;
}

export async function insertInventory(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO donated_inventory
       (offer_id, exchange_transaction_id, book_id, book_copy_id, barcode, source,
        condition_grade, status, notes, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.offerId || null,
      data.exchangeTransactionId || null,
      data.bookId,
      data.bookCopyId,
      data.barcode,
      data.source,
      data.conditionGrade || 'good',
      data.status || 'available',
      data.notes || null,
      data.userId || null
    ]
  );
  return result.insertId;
}

export function findInventoryItem(id, connection = pool) {
  return connection.execute(
    `SELECT di.id, di.offer_id, di.exchange_transaction_id, di.book_id, di.book_copy_id,
            di.barcode, di.source, di.condition_grade, di.status, di.notes, di.created_at,
            b.title, b.author, b.isbn
       FROM donated_inventory di
       LEFT JOIN books b ON b.id = di.book_id
      WHERE di.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

function inventoryWhere(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.source) {
    clauses.push('di.source = ?');
    params.push(filters.source);
  }
  if (filters.status) {
    clauses.push('di.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    clauses.push('(b.title LIKE ? OR b.author LIKE ? OR di.barcode LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export async function listInventory(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = inventoryWhere(filters);
  const [rows] = await pool.execute(
    `SELECT di.id, di.offer_id, di.book_id, di.book_copy_id, di.barcode, di.source,
            di.condition_grade, di.status, di.created_at,
            b.title, b.author, b.isbn
       FROM donated_inventory di
       LEFT JOIN books b ON b.id = di.book_id
       ${clause}
      ORDER BY di.created_at DESC, di.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
  return rows;
}

export async function countInventory(filters = {}) {
  const { clause, params } = inventoryWhere(filters);
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total
       FROM donated_inventory di
       LEFT JOIN books b ON b.id = di.book_id
       ${clause}`,
    params
  );
  return Number(rows[0]?.total || 0);
}

export async function createExchange(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO exchange_transactions (offer_id, member_id, status, notes, completed_by_user_id, completed_at)
     VALUES (?, ?, 'completed', ?, ?, NOW())`,
    [data.offerId, data.memberId, data.notes || null, data.userId]
  );
  await connection.execute(
    "UPDATE donation_offers SET status = 'exchanged' WHERE id = ?",
    [data.offerId]
  );
  return result.insertId;
}

export function findExchange(id, connection = pool) {
  return connection.execute(
    `SELECT id, offer_id, member_id, status, notes, completed_by_user_id, completed_at, created_at
       FROM exchange_transactions WHERE id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function markConverted(connection, offerId) {
  await connection.execute("UPDATE donation_offers SET status = 'converted' WHERE id = ?", [offerId]);
}
