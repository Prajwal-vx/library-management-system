import { pool } from '../db/pool.js';
import { toDbDateTime } from '../utils/dates.js';

export function countForUser(userId, connection = pool) {
  return connection.execute(
    'SELECT COUNT(*) AS total FROM sync_events WHERE user_id = ?',
    [userId]
  ).then(([rows]) => Number(rows[0]?.total || 0));
}

export function recentForUser(userId, limit = 50, connection = pool) {
  return connection.execute(
    `SELECT id, client_id, method, path, occurred_at, received_at
       FROM sync_events WHERE user_id = ?
      ORDER BY received_at DESC, id DESC LIMIT ?`,
    [userId, limit]
  ).then(([rows]) => rows);
}

export async function insertEvents(connection, userId, events) {
  let stored = 0;
  for (const event of events) {
    const occurredAt = event.occurred_at ? toDbDateTime(event.occurred_at) : null;
    const [result] = await connection.execute(
      `INSERT IGNORE INTO sync_events (user_id, client_id, method, path, payload, occurred_at)
       VALUES (?, ?, ?, ?, NULL, ?)`,
      [userId, event.client_id, event.method, event.path, occurredAt]
    );
    if (result.affectedRows > 0) stored += 1;
  }
  return stored;
}
