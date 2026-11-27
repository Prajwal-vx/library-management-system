import { pool } from '../db/pool.js';

export function find(userId, connection = pool) {
  return connection.execute(
    `SELECT user_id, theme, language, updated_at
       FROM user_preferences WHERE user_id = ? LIMIT 1`,
    [userId]
  ).then(([rows]) => rows[0] || null);
}

export async function upsert(connection, userId, theme, language) {
  await connection.execute(
    `INSERT INTO user_preferences (user_id, theme, language)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE theme = VALUES(theme), language = VALUES(language)`,
    [userId, theme, language]
  );
  return find(userId, connection);
}
