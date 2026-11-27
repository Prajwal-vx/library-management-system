import { pool, query, queryOne } from '../db/pool.js';

const NOTIFICATION_SELECT = `id, user_id, title, body, type, related_entity_type,
  related_entity_id, read_at, created_at`;

export function listForUser(userId, pagination = { limit: 20, offset: 0 }) {
  return query(
    `SELECT ${NOTIFICATION_SELECT} FROM notifications
      WHERE user_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ? OFFSET ?`,
    [userId, pagination.limit, pagination.offset]
  );
}

export function countForUser(userId) {
  return queryOne(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END) AS unread
       FROM notifications WHERE user_id = ?`,
    [userId]
  ).then((row) => ({
    total: Number(row?.total || 0),
    unread: Number(row?.unread || 0)
  }));
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${NOTIFICATION_SELECT} FROM notifications WHERE id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function insert(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO notifications (user_id, title, body, type, related_entity_type, related_entity_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      data.user_id,
      data.title,
      data.body || null,
      data.type || 'general',
      data.related_entity_type || null,
      data.related_entity_id || null
    ]
  );
  return result.insertId;
}

export async function insertMany(connection, userIds, data) {
  let inserted = 0;
  for (const userId of userIds) {
    await insert(connection, { ...data, user_id: userId });
    inserted += 1;
  }
  return inserted;
}

export async function markRead(connection, id, userId) {
  const [result] = await connection.execute(
    `UPDATE notifications SET read_at = NOW()
      WHERE id = ? AND user_id = ? AND read_at IS NULL`,
    [id, userId]
  );
  return result.affectedRows > 0;
}

export async function markAllRead(connection, userId) {
  const [result] = await connection.execute(
    'UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL',
    [userId]
  );
  return result.affectedRows;
}
