import { createHash, randomBytes } from 'node:crypto';
import { pool, query, queryOne } from '../db/pool.js';
import { toDbDateTime } from '../utils/dates.js';

export const generateResetToken = () => randomBytes(32).toString('hex');
export const hashResetToken = (token) => createHash('sha256').update(token).digest('hex');

export async function createSession(connection, { userId, jti, tokenVersion, expiresAt }) {
  await connection.execute(
    `INSERT INTO sessions (user_id, jti, token_version, expires_at)
     VALUES (?, ?, ?, ?)`,
    [userId, jti, tokenVersion, toDbDateTime(expiresAt)]
  );
}

export async function revokeSession(sessionId) {
  await pool.execute('UPDATE sessions SET revoked_at = NOW() WHERE id = ? AND revoked_at IS NULL', [sessionId]);
}

export async function revokeAllSessions(userId, connection = pool) {
  await connection.execute(
    'UPDATE sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
    [userId]
  );
}

export async function createResetToken(connection, userId, expiresAt) {
  const token = generateResetToken();
  await connection.execute(
    `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
     VALUES (?, ?, ?)`,
    [userId, hashResetToken(token), toDbDateTime(expiresAt)]
  );
  return token;
}

export async function findValidResetToken(tokenHash) {
  return queryOne(
    `SELECT id, user_id, token_hash, expires_at
       FROM password_reset_tokens
      WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()
      LIMIT 1`,
    [tokenHash]
  );
}

export async function markResetTokenUsed(connection, id) {
  await connection.execute(
    'UPDATE password_reset_tokens SET used_at = NOW() WHERE id = ? AND used_at IS NULL',
    [id]
  );
}

/** Invalidate every outstanding reset token when an account password changes. */
export async function invalidateResetTokensForUser(connection, userId) {
  await connection.execute(
    'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL',
    [userId]
  );
}

export async function deleteExpiredResetTokens() {
  await query('DELETE FROM password_reset_tokens WHERE expires_at < NOW() - INTERVAL 7 DAY');
}
