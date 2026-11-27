import { pool, query, queryOne } from '../db/pool.js';

const LIST_SELECT = `rl.id, rl.title, rl.description, rl.list_type, rl.status,
  rl.created_by_user_id, rl.created_at, rl.updated_at,
  u.name AS created_by_name,
  (SELECT COUNT(*) FROM reading_list_items i WHERE i.list_id = rl.id) AS item_count`;

const LIST_JOINS = `FROM reading_lists rl JOIN users u ON u.id = rl.created_by_user_id`;

export async function listReadingLists(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const where = filters.status ? 'WHERE rl.status = ?' : '';
  const params = filters.status ? [filters.status] : [];
  return query(
    `SELECT ${LIST_SELECT} ${LIST_JOINS} ${where}
      ORDER BY rl.created_at DESC, rl.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countReadingLists(filters = {}) {
  const where = filters.status ? 'WHERE rl.status = ?' : '';
  const row = await queryOne(`SELECT COUNT(*) AS total ${LIST_JOINS} ${where}`, filters.status ? [filters.status] : []);
  return Number(row?.total || 0);
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${LIST_SELECT} ${LIST_JOINS} WHERE rl.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function itemsForList(listId, connection = pool) {
  return connection.execute(
    `SELECT i.id, i.list_id, i.book_id, i.sort_order, i.is_required,
            b.title AS book_title, b.author AS book_author, b.cover_image_url,
            b.available_copies, b.total_copies, b.is_active, c.name AS category
       FROM reading_list_items i
       JOIN books b ON b.id = i.book_id
       LEFT JOIN categories c ON c.id = b.category_id
      WHERE i.list_id = ?
      ORDER BY i.sort_order ASC, i.id ASC`,
    [listId]
  ).then(([rows]) => rows.map((row) => ({
    ...row,
    available_copies: Number(row.available_copies || 0),
    total_copies: Number(row.total_copies || 0),
    is_required: Boolean(row.is_required),
    is_available: Boolean(row.is_active) && Number(row.available_copies || 0) > 0
  })));
}

export function findItemByBook(listId, bookId, connection = pool) {
  return connection.execute(
    'SELECT id, book_id FROM reading_list_items WHERE list_id = ? AND book_id = ? LIMIT 1',
    [listId, bookId]
  ).then(([rows]) => rows[0] || null);
}

export function findItemById(listId, itemId, connection = pool) {
  return connection.execute(
    'SELECT id, list_id, book_id FROM reading_list_items WHERE id = ? AND list_id = ? LIMIT 1',
    [itemId, listId]
  ).then(([rows]) => rows[0] || null);
}

export async function create(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO reading_lists (title, description, list_type, status, created_by_user_id)
      VALUES (?, ?, ?, ?, ?)`,
    [data.title, data.description || null, data.listType || 'reading_list', data.status || 'active', data.createdBy]
  );
  return result.insertId;
}

export async function update(connection, id, data) {
  const [result] = await connection.execute(
    `UPDATE reading_lists
        SET title = ?, description = ?, list_type = ?, status = ?
      WHERE id = ?`,
    [data.title, data.description || null, data.listType || 'reading_list', data.status || 'active', id]
  );
  return result.affectedRows > 0;
}

export async function addItem(connection, listId, data) {
  const [result] = await connection.execute(
    `INSERT INTO reading_list_items (list_id, book_id, sort_order, is_required)
      VALUES (?, ?, ?, ?)`,
    [listId, data.bookId, data.sortOrder ?? 0, data.isRequired === false ? 0 : 1]
  );
  return result.insertId;
}

export async function removeItem(connection, itemId) {
  const [result] = await connection.execute('DELETE FROM reading_list_items WHERE id = ?', [itemId]);
  return result.affectedRows > 0;
}

export async function upsertListReservation(connection, listId, memberId) {
  await connection.execute(
    `INSERT INTO reading_list_reservations (list_id, member_id, status)
      VALUES (?, ?, 'active')
      ON DUPLICATE KEY UPDATE status = 'active'`,
    [listId, memberId]
  );
}
