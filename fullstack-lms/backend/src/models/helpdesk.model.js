import { pool } from '../db/pool.js';

const TICKET_SELECT = `t.id, t.member_id, t.user_id, t.category, t.subject, t.body, t.priority,
  t.status, t.assigned_to_user_id, t.first_response_at, t.resolved_at, t.closed_at,
  t.created_at, t.updated_at, u.name AS requester_name, u.email AS requester_email,
  m.membership_no, au.name AS assignee_name`;

const TICKET_JOINS = `FROM helpdesk_tickets t
  JOIN users u ON u.id = t.user_id
  LEFT JOIN members m ON m.id = t.member_id
  LEFT JOIN users au ON au.id = t.assigned_to_user_id`;

const COMMENT_SELECT = `c.id, c.ticket_id, c.author_user_id, c.body, c.is_staff, c.created_at,
  u.name AS author_name, u.role AS author_role`;

function buildWhere(filters = {}, viewerUserId = null) {
  const clauses = [];
  const params = [];
  if (viewerUserId) {
    clauses.push('t.user_id = ?');
    params.push(viewerUserId);
  }
  if (filters.status) {
    clauses.push('t.status = ?');
    params.push(filters.status);
  }
  if (filters.category) {
    clauses.push('t.category = ?');
    params.push(filters.category);
  }
  if (filters.priority) {
    clauses.push('t.priority = ?');
    params.push(filters.priority);
  }
  if (filters.q) {
    clauses.push('(t.subject LIKE ? OR t.body LIKE ? OR u.name LIKE ?)');
    const like = `%${filters.q}%`;
    params.push(like, like, like);
  }
  if (filters.from) {
    clauses.push('t.created_at >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    clauses.push('t.created_at <= ?');
    params.push(filters.to);
  }
  return { clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export function listTickets(
  filters = {},
  pagination = { limit: 20, offset: 0 },
  viewerUserId = null
) {
  const { clause, params } = buildWhere(filters, viewerUserId);
  return pool.execute(
    `SELECT ${TICKET_SELECT} ${TICKET_JOINS} ${clause}
      ORDER BY
        CASE t.status WHEN 'open' THEN 0 WHEN 'assigned' THEN 1 WHEN 'resolved' THEN 2 ELSE 3 END,
        t.created_at DESC, t.id DESC
      LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  ).then(([rows]) => rows);
}

export async function countTickets(filters = {}, viewerUserId = null) {
  const { clause, params } = buildWhere(filters, viewerUserId);
  const [rows] = await pool.execute(`SELECT COUNT(*) AS total ${TICKET_JOINS} ${clause}`, params);
  return Number(rows[0]?.total || 0);
}

export function findTicket(id, connection = pool) {
  return connection.execute(
    `SELECT ${TICKET_SELECT} ${TICKET_JOINS} WHERE t.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export async function insertTicket(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO helpdesk_tickets
       (member_id, user_id, category, subject, body, priority)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [data.memberId || null, data.userId, data.category, data.subject, data.body, data.priority]
  );
  return Number(result.insertId);
}

export async function updateTicket(connection, id, data) {
  const sets = [];
  const params = [];
  const fields = {
    status: 'status',
    assignedTo: 'assigned_to_user_id',
    firstResponseAt: 'first_response_at',
    resolvedAt: 'resolved_at',
    closedAt: 'closed_at'
  };
  Object.entries(fields).forEach(([key, column]) => {
    if (data[key] !== undefined) {
      sets.push(`${column} = ?`);
      params.push(data[key]);
    }
  });
  if (!sets.length) return false;
  const [result] = await connection.execute(
    `UPDATE helpdesk_tickets SET ${sets.join(', ')} WHERE id = ?`,
    [...params, id]
  );
  return result.affectedRows > 0;
}

export function listComments(ticketId, connection = pool) {
  return connection.execute(
    `SELECT ${COMMENT_SELECT}
       FROM helpdesk_comments c
       JOIN users u ON u.id = c.author_user_id
      WHERE c.ticket_id = ?
      ORDER BY c.created_at ASC, c.id ASC`,
    [ticketId]
  ).then(([rows]) => rows);
}

export async function insertComment(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO helpdesk_comments (ticket_id, author_user_id, body, is_staff)
     VALUES (?, ?, ?, ?)`,
    [data.ticketId, data.authorUserId, data.body, data.isStaff ? 1 : 0]
  );
  return Number(result.insertId);
}

export async function insertAssignment(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO helpdesk_assignments
       (ticket_id, assigned_to_user_id, assigned_by_user_id, note)
     VALUES (?, ?, ?, ?)`,
    [data.ticketId, data.assignedToUserId, data.assignedByUserId, data.note || null]
  );
  return Number(result.insertId);
}

export function listAssignments(ticketId, connection = pool) {
  return connection.execute(
    `SELECT a.id, a.ticket_id, a.assigned_to_user_id, a.assigned_by_user_id, a.note, a.created_at,
            au.name AS assignee_name, byu.name AS assigned_by_name
       FROM helpdesk_assignments a
       JOIN users au ON au.id = a.assigned_to_user_id
       JOIN users byu ON byu.id = a.assigned_by_user_id
      WHERE a.ticket_id = ?
      ORDER BY a.created_at ASC, a.id ASC`,
    [ticketId]
  ).then(([rows]) => rows);
}

export async function findUser(userId, connection = pool) {
  const [rows] = await connection.execute(
    'SELECT id, name, email, role, status FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  return rows[0] || null;
}
