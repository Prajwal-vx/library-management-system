import { randomUUID } from 'node:crypto';
import { pool } from '../db/pool.js';

const CARD_SELECT = `c.id, c.member_id, c.card_uuid, c.issued_at, c.is_active`;

const CARD_DETAILS_SELECT = `c.id AS card_id, c.card_uuid, c.issued_at, c.is_active,
  m.id AS member_id, m.membership_no, m.membership_expires_at, m.trust_tier,
  m.status AS member_status, u.name, u.student_id, u.phone, u.email`;

const CARD_DETAILS_JOINS = `FROM digital_cards c
  JOIN members m ON m.id = c.member_id
  JOIN users u ON u.id = m.user_id`;

export function findByMemberId(memberId, connection = pool) {
  return connection.execute(
    `SELECT ${CARD_SELECT} ${CARD_DETAILS_JOINS} WHERE c.member_id = ? LIMIT 1`,
    [memberId]
  ).then(([rows]) => rows[0] || null);
}

export function findByUuid(cardUuid, connection = pool) {
  return connection.execute(
    `SELECT ${CARD_SELECT} ${CARD_DETAILS_JOINS} WHERE c.card_uuid = ? LIMIT 1`,
    [cardUuid]
  ).then(([rows]) => rows[0] || null);
}

export function detailsByMemberId(memberId, connection = pool) {
  return connection.execute(
    `SELECT ${CARD_DETAILS_SELECT} ${CARD_DETAILS_JOINS} WHERE c.member_id = ? LIMIT 1`,
    [memberId]
  ).then(([rows]) => rows[0] || null);
}

export function detailsByUuid(cardUuid, connection = pool) {
  return connection.execute(
    `SELECT ${CARD_DETAILS_SELECT} ${CARD_DETAILS_JOINS} WHERE c.card_uuid = ? LIMIT 1`,
    [cardUuid]
  ).then(([rows]) => rows[0] || null);
}

export async function ensureForMember(connection, memberId) {
  let card = await findByMemberId(memberId, connection);
  if (card) return card;

  await connection.execute(
    `INSERT IGNORE INTO digital_cards (member_id, card_uuid, issued_at, is_active)
     VALUES (?, ?, CURDATE(), 1)`,
    [memberId, randomUUID()]
  );
  return findByMemberId(memberId, connection);
}

export async function regenerate(connection, memberId) {
  const [result] = await connection.execute(
    `UPDATE digital_cards
        SET card_uuid = ?, issued_at = CURDATE(), is_active = 1
      WHERE member_id = ?`,
    [randomUUID(), memberId]
  );
  if (!result.affectedRows) return ensureForMember(connection, memberId);
  return findByMemberId(memberId, connection);
}
