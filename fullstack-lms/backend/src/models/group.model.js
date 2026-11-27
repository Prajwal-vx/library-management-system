import { pool, query, queryOne } from '../db/pool.js';

const GROUP_SELECT = `g.id, g.name, g.description, g.created_by_user_id, g.status, g.created_at, g.updated_at,
  u.name AS created_by_name`;

const GROUP_JOINS = `FROM borrow_groups g
  JOIN users u ON u.id = g.created_by_user_id`;

const REQUEST_SELECT = `r.id, r.group_id, r.book_id, r.requested_by_user_id, r.borrower_member_id, r.loan_id,
  r.due_at, r.status, r.notes, r.decided_by_user_id, r.decided_at, r.created_at, r.updated_at,
  g.name AS group_name, b.title AS book_title, b.author AS book_author,
  u.name AS requester_name, u.email AS requester_email`;

const REQUEST_JOINS = `FROM group_borrow_requests r
  JOIN borrow_groups g ON g.id = r.group_id
  JOIN books b ON b.id = r.book_id
  JOIN users u ON u.id = r.requested_by_user_id`;

const REQUEST_EDITABLE = new Set([
  'status', 'notes', 'borrower_member_id', 'loan_id', 'decided_by_user_id', 'decided_at'
]);

export async function listGroups(userId = null) {
  const params = [];
  let clause = "WHERE g.status = 'active'";
  if (userId) {
    clause += ' AND EXISTS (SELECT 1 FROM borrow_group_members gm WHERE gm.group_id = g.id AND gm.user_id = ?)';
    params.push(userId);
  }
  return query(
    `SELECT ${GROUP_SELECT},
       (SELECT COUNT(*) FROM group_borrow_requests gr WHERE gr.group_id = g.id) AS request_count
     ${GROUP_JOINS} ${clause}
     ORDER BY g.created_at DESC, g.id DESC`,
    params
  );
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${GROUP_SELECT} ${GROUP_JOINS} WHERE g.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function listMembers(groupId, connection = pool) {
  return connection.execute(
    `SELECT gm.id, gm.group_id, gm.user_id, gm.role, gm.joined_at,
            u.name, u.email, u.student_id, u.phone
       FROM borrow_group_members gm
       JOIN users u ON u.id = gm.user_id
      WHERE gm.group_id = ?
      ORDER BY FIELD(gm.role, 'leader', 'member'), gm.id`,
    [groupId]
  ).then(([rows]) => rows);
}

export function findMember(groupId, userId, connection = pool) {
  return connection.execute(
    `SELECT id, group_id, user_id, role, joined_at
       FROM borrow_group_members
      WHERE group_id = ? AND user_id = ? LIMIT 1`,
    [groupId, userId]
  ).then(([rows]) => rows[0] || null);
}

export function memberUserIds(groupId, connection = pool) {
  return connection.execute(
    'SELECT user_id FROM borrow_group_members WHERE group_id = ? ORDER BY id',
    [groupId]
  ).then(([rows]) => rows.map((row) => row.user_id));
}

export function findUsersByIdentifier(identifier, connection = pool) {
  const like = `%${identifier}%`;
  return connection.execute(
    `SELECT id, name, email, student_id, role, status
       FROM users
      WHERE email = ? OR student_id = ? OR name = ? OR name LIKE ?
      ORDER BY CASE
        WHEN email = ? THEN 0
        WHEN student_id = ? THEN 1
        WHEN name = ? THEN 2
        ELSE 3
      END, id
      LIMIT 10`,
    [identifier, identifier, identifier, like, identifier, identifier, identifier]
  ).then(([rows]) => rows);
}

export async function create(connection, { name, description = null, createdBy }) {
  const [result] = await connection.execute(
    `INSERT INTO borrow_groups (name, description, created_by_user_id, status)
     VALUES (?, ?, ?, 'active')`,
    [name, description || null, createdBy]
  );
  return result.insertId;
}

export async function addMember(connection, { groupId, userId, role = 'member' }) {
  const [result] = await connection.execute(
    `INSERT INTO borrow_group_members (group_id, user_id, role) VALUES (?, ?, ?)`,
    [groupId, userId, role]
  );
  return result.insertId;
}

export async function removeMember(connection, groupId, userId) {
  const [result] = await connection.execute(
    'DELETE FROM borrow_group_members WHERE group_id = ? AND user_id = ?',
    [groupId, userId]
  );
  return result.affectedRows > 0;
}

export async function dissolve(connection, id) {
  const [result] = await connection.execute(
    `UPDATE borrow_groups SET status = 'dissolved' WHERE id = ? AND status = 'active'`,
    [id]
  );
  return result.affectedRows > 0;
}

export function listRequestsForGroup(groupId, connection = pool) {
  return connection.execute(
    `SELECT ${REQUEST_SELECT} ${REQUEST_JOINS}
      WHERE r.group_id = ?
      ORDER BY r.created_at DESC, r.id DESC`,
    [groupId]
  ).then(([rows]) => rows);
}

export function findRequest(id, connection = pool) {
  return connection.execute(
    `SELECT ${REQUEST_SELECT} ${REQUEST_JOINS} WHERE r.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function listAllRequests(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    where.push('(g.name LIKE ? OR b.title LIKE ? OR b.author LIKE ? OR u.name LIKE ? OR u.email LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return query(
    `SELECT ${REQUEST_SELECT} ${REQUEST_JOINS} ${clause}
      ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countRequests(filters = {}) {
  const where = [];
  const params = [];
  if (filters.status) {
    where.push('r.status = ?');
    params.push(filters.status);
  }
  if (filters.q) {
    where.push('(g.name LIKE ? OR b.title LIKE ? OR b.author LIKE ? OR u.name LIKE ? OR u.email LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const row = await queryOne(`SELECT COUNT(*) AS total ${REQUEST_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export async function createRequest(connection, { groupId, bookId, requestedBy, dueAt = null }) {
  const [result] = await connection.execute(
    `INSERT INTO group_borrow_requests (group_id, book_id, requested_by_user_id, due_at, status)
     VALUES (?, ?, ?, ?, 'pending')`,
    [groupId, bookId, requestedBy, dueAt]
  );
  return result.insertId;
}

export async function updateRequest(connection, id, data) {
  const entries = Object.entries(data).filter(([key, value]) => REQUEST_EDITABLE.has(key) && value !== undefined);
  if (!entries.length) return false;
  const setSql = entries.map(([key]) => `${key} = ?`).join(', ');
  const [result] = await connection.execute(
    `UPDATE group_borrow_requests SET ${setSql} WHERE id = ?`,
    [...entries.map(([, value]) => value), id]
  );
  return result.affectedRows > 0;
}
