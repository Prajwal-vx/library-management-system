import { pool, query, queryOne } from '../db/pool.js';

const REQUEST_SELECT = `r.id, r.member_id, r.title, r.author, r.isbn, r.reason, r.status,
  r.decision_notes, r.decided_by_user_id, r.decided_at, r.created_at, r.updated_at,
  u.name AS member_name, m.membership_no,
  (SELECT COUNT(*) FROM book_request_votes v WHERE v.request_id = r.id) AS vote_count,
  CAST(EXISTS(
    SELECT 1 FROM book_request_votes mv WHERE mv.request_id = r.id AND mv.member_id = ?
  ) AS UNSIGNED) AS voted_by_me`;

const REQUEST_JOINS = `FROM book_requests r
  JOIN members m ON m.id = r.member_id
  JOIN users u ON u.id = m.user_id`;

const withVoteFlag = (row) => (row ? { ...row, voted_by_me: Boolean(row.voted_by_me) } : null);

function buildWhere(filters = {}, memberId = null) {
  const where = [];
  const params = [];
  if (memberId) {
    where.push('r.member_id = ?');
    params.push(memberId);
  }
  if (filters.status) {
    where.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    where.push('(r.title LIKE ? OR r.author LIKE ? OR r.isbn LIKE ? OR u.name LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like);
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export async function listRequests(
  filters = {},
  pagination = { limit: 20, offset: 0 },
  { viewerMemberId = null, memberId = null } = {}
) {
  const { clause, params } = buildWhere(filters, memberId);
  const order = filters.sort === 'votes'
    ? 'vote_count DESC, r.created_at DESC, r.id DESC'
    : 'r.created_at DESC, r.id DESC';
  const rows = await query(
    `SELECT ${REQUEST_SELECT} ${REQUEST_JOINS} ${clause}
      ORDER BY ${order} LIMIT ? OFFSET ?`,
    [viewerMemberId || 0, ...params, pagination.limit, pagination.offset]
  );
  return rows.map(withVoteFlag);
}

export async function countRequests(filters = {}, memberId = null) {
  const { clause, params } = buildWhere(filters, memberId);
  const row = await queryOne(`SELECT COUNT(*) AS total ${REQUEST_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findById(id, viewerMemberId = null, connection = pool) {
  return connection.execute(
    `SELECT ${REQUEST_SELECT} ${REQUEST_JOINS} WHERE r.id = ? LIMIT 1`,
    [viewerMemberId || 0, id]
  ).then(([rows]) => withVoteFlag(rows[0] || null));
}

export function findRawById(id, connection = pool) {
  return connection.execute(
    `SELECT * FROM book_requests WHERE id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function toBuy(limit = 50, viewerMemberId = null) {
  const rows = await query(
    `SELECT ${REQUEST_SELECT} ${REQUEST_JOINS}
      WHERE r.status IN ('pending', 'shortlisted')
      ORDER BY vote_count DESC, r.created_at DESC, r.id DESC LIMIT ?`,
    [viewerMemberId || 0, limit]
  );
  return rows.map(withVoteFlag);
}

export async function create(connection, { memberId, title, author = null, isbn = null, reason = null }) {
  const [result] = await connection.execute(
    `INSERT INTO book_requests (member_id, title, author, isbn, reason, status)
     VALUES (?, ?, ?, ?, ?, 'pending')`,
    [memberId, title, author, isbn, reason]
  );
  return result.insertId;
}

export async function setStatus(connection, id, { status, notes = null, decidedBy = null }) {
  const [result] = await connection.execute(
    `UPDATE book_requests
        SET status = ?, decision_notes = ?, decided_by_user_id = ?, decided_at = NOW()
      WHERE id = ?`,
    [status, notes, decidedBy, id]
  );
  return result.affectedRows > 0;
}

export async function remove(connection, id) {
  const [result] = await connection.execute(`DELETE FROM book_requests WHERE id = ?`, [id]);
  return result.affectedRows > 0;
}

export function findVote(requestId, memberId, connection = pool) {
  return connection.execute(
    `SELECT id, request_id, member_id FROM book_request_votes
      WHERE request_id = ? AND member_id = ? LIMIT 1`,
    [requestId, memberId]
  ).then(([rows]) => rows[0] || null);
}

export async function insertVote(connection, requestId, memberId) {
  const [result] = await connection.execute(
    `INSERT INTO book_request_votes (request_id, member_id) VALUES (?, ?)`,
    [requestId, memberId]
  );
  return result.insertId;
}

export async function deleteVote(connection, requestId, memberId) {
  const [result] = await connection.execute(
    `DELETE FROM book_request_votes WHERE request_id = ? AND member_id = ?`,
    [requestId, memberId]
  );
  return result.affectedRows > 0;
}

export async function countVotes(requestId, connection = pool) {
  const [rows] = await connection.execute(
    `SELECT COUNT(*) AS total FROM book_request_votes WHERE request_id = ?`,
    [requestId]
  );
  return Number(rows[0]?.total || 0);
}
