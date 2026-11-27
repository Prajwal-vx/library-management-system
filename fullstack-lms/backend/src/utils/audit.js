import { pool } from '../db/pool.js';

export async function logAudit({
  connection = pool,
  userId = null,
  action,
  entityType = null,
  entityId = null,
  details = null,
  ip = null
}) {
  await connection.execute(
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, ip)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [userId, action, entityType, entityId, details ? JSON.stringify(details) : null, ip]
  );
}
