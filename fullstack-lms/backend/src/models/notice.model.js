import { pool, query, queryOne } from '../db/pool.js';

const NOTICE_SELECT = `n.id, n.title, n.body, n.type, n.pinned, n.status,
  n.published_at, n.expires_at, n.created_by_user_id, n.created_at, n.updated_at,
  u.name AS created_by_name,
  (SELECT COUNT(*) FROM event_rsvps r WHERE r.notice_id = n.id AND r.status = 'going') AS going_count,
  (SELECT COUNT(*) FROM event_rsvps r WHERE r.notice_id = n.id AND r.status = 'maybe') AS maybe_count,
  (SELECT COUNT(*) FROM event_rsvps r WHERE r.notice_id = n.id AND r.status = 'declined') AS declined_count,
  (SELECT r.status FROM event_rsvps r WHERE r.notice_id = n.id AND r.member_id = ? LIMIT 1) AS my_rsvp`;

const NOTICE_JOINS = `FROM notices n
  JOIN users u ON u.id = n.created_by_user_id`;

const decorate = (row) => (
  row
    ? {
        ...row,
        pinned: Boolean(row.pinned),
        rsvp_counts: {
          going: Number(row.going_count || 0),
          maybe: Number(row.maybe_count || 0),
          declined: Number(row.declined_count || 0)
        }
      }
    : null
);

function buildWhere(filters = {}, staff = false) {
  const where = [];
  const params = [];
  if (!staff) {
    where.push("n.status = 'published'");
  }
  if (filters.type) {
    where.push('n.type = ?');
    params.push(filters.type);
  }
  if (filters.q) {
    where.push('(n.title LIKE ? OR n.body LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like);
  }
  if (filters.pinned !== undefined && filters.pinned !== null) {
    where.push('n.pinned = ?');
    params.push(filters.pinned ? 1 : 0);
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export async function listNotices(
  filters = {},
  pagination = { limit: 20, offset: 0 },
  { viewerMemberId = null, staff = false } = {}
) {
  const { clause, params } = buildWhere(filters, staff);
  const rows = await query(
    `SELECT ${NOTICE_SELECT} ${NOTICE_JOINS} ${clause}
      ORDER BY n.pinned DESC, n.published_at DESC, n.id DESC LIMIT ? OFFSET ?`,
    [viewerMemberId || 0, ...params, pagination.limit, pagination.offset]
  );
  return rows.map(decorate);
}

export async function countNotices(filters = {}, staff = false) {
  const { clause, params } = buildWhere(filters, staff);
  const row = await queryOne(`SELECT COUNT(*) AS total ${NOTICE_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export async function events(viewerMemberId = null, limit = 100) {
  const rows = await query(
    `SELECT ${NOTICE_SELECT} ${NOTICE_JOINS}
      WHERE n.status = 'published' AND n.type IN ('book_club', 'author_talk')
      ORDER BY CASE WHEN n.expires_at IS NULL OR n.expires_at >= NOW() THEN 0 ELSE 1 END,
               CASE WHEN n.expires_at >= NOW() THEN n.expires_at END ASC,
               n.published_at DESC, n.id DESC
      LIMIT ?`,
    [viewerMemberId || 0, limit]
  );
  return rows.map(decorate);
}

export function findById(id, viewerMemberId = null, connection = pool) {
  return connection.execute(
    `SELECT ${NOTICE_SELECT} ${NOTICE_JOINS} WHERE n.id = ? LIMIT 1`,
    [viewerMemberId || 0, id]
  ).then(([rows]) => decorate(rows[0] || null));
}

export async function create(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO notices
       (title, body, type, pinned, status, published_at, expires_at, created_by_user_id)
     VALUES (?, ?, ?, ?, 'published', ?, ?, ?)`,
    [
      data.title,
      data.body,
      data.type || 'announcement',
      data.pinned ? 1 : 0,
      data.publishedAt || null,
      data.expiresAt || null,
      data.createdBy
    ]
  );
  return result.insertId;
}

export async function update(connection, id, fields) {
  const entries = Object.entries(fields).filter(([, value]) => value !== undefined && value !== null);
  if (!entries.length) return false;
  const setSql = entries.map(([field]) => `${field} = ?`).join(', ');
  const [result] = await connection.execute(
    `UPDATE notices SET ${setSql} WHERE id = ?`,
    [...entries.map(([, value]) => value), id]
  );
  return result.affectedRows > 0;
}

export async function archive(connection, id) {
  const [result] = await connection.execute(
    `UPDATE notices SET status = 'archived' WHERE id = ?`,
    [id]
  );
  return result.affectedRows > 0;
}

export function findRsvp(noticeId, memberId, connection = pool) {
  return connection.execute(
    `SELECT id, notice_id, member_id, status, responded_at
       FROM event_rsvps WHERE notice_id = ? AND member_id = ? LIMIT 1`,
    [noticeId, memberId]
  ).then(([rows]) => rows[0] || null);
}

export async function upsertRsvp(connection, noticeId, memberId, status) {
  await connection.execute(
    `INSERT INTO event_rsvps (notice_id, member_id, status)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE status = VALUES(status), responded_at = NOW()`,
    [noticeId, memberId, status]
  );
  return findRsvp(noticeId, memberId, connection);
}
