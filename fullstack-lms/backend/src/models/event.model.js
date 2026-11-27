import { pool, query, queryOne } from '../db/pool.js';

const EVENT_SELECT = `e.id, e.title, e.description, e.type, e.location, e.starts_at, e.ends_at,
  e.registration_deadline, e.capacity, e.waitlist_enabled, e.status,
  e.created_by_user_id, e.created_at, e.updated_at,
  u.name AS created_by_name,
  (SELECT COUNT(*) FROM event_registrations er
    WHERE er.event_id = e.id AND er.status IN ('registered', 'attended')) AS confirmed_count,
  (SELECT COUNT(*) FROM event_registrations er
    WHERE er.event_id = e.id AND er.status = 'waitlisted') AS waitlisted_count,
  (SELECT COUNT(*) FROM event_registrations er
    WHERE er.event_id = e.id AND er.status = 'attended') AS attended_count`;

const EVENT_JOINS = `FROM events e LEFT JOIN users u ON u.id = e.created_by_user_id`;

const like = (value) => `%${String(value)}%`;

function eventWhere(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.status) {
    clauses.push('e.status = ?');
    params.push(filters.status);
  }
  if (filters.type) {
    clauses.push('e.type = ?');
    params.push(filters.type);
  }
  if (filters.q) {
    clauses.push('(e.title LIKE ? OR e.description LIKE ? OR e.location LIKE ?)');
    const value = like(filters.q);
    params.push(value, value, value);
  }
  return {
    clause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  };
}

export async function listEvents(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const { clause, params } = eventWhere(filters);
  return query(
    `SELECT ${EVENT_SELECT} ${EVENT_JOINS} ${clause}
      ORDER BY e.starts_at ASC, e.id ASC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countEvents(filters = {}) {
  const { clause, params } = eventWhere(filters);
  const row = await queryOne(`SELECT COUNT(*) AS total ${EVENT_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function findEventById(id, connection = pool, lock = false) {
  return connection
    .execute(`SELECT ${EVENT_SELECT} ${EVENT_JOINS} WHERE e.id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [id])
    .then(([rows]) => rows[0] || null);
}

export async function createEvent(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO events
       (title, description, type, location, starts_at, ends_at, registration_deadline,
        capacity, waitlist_enabled, status, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title,
      data.description || null,
      data.type || 'library_event',
      data.location || null,
      data.startsAt,
      data.endsAt,
      data.registrationDeadline || null,
      data.capacity || 0,
      data.waitlistEnabled === false ? 0 : 1,
      data.status || 'published',
      data.createdByUserId
    ]
  );
  return result.insertId;
}

export async function setEventStatus(connection, id, status) {
  await connection.execute('UPDATE events SET status = ? WHERE id = ?', [status, id]);
}

export function listRegistrations(eventId, connection = pool) {
  return connection
    .execute(
      `SELECT er.id, er.event_id, er.user_id, er.member_id, er.status, er.registered_at,
              er.attended_at, er.notes, er.created_at, er.updated_at,
              u.name AS user_name, u.email AS user_email, u.role AS user_role,
              m.membership_no
         FROM event_registrations er
         JOIN users u ON u.id = er.user_id
         LEFT JOIN members m ON m.id = er.member_id
        WHERE er.event_id = ?
        ORDER BY er.registered_at, er.id`,
      [eventId]
    )
    .then(([rows]) => rows);
}

export function findRegistration(eventId, userId, connection = pool, lock = false) {
  return connection
    .execute(
      `SELECT id, event_id, user_id, member_id, status, registered_at, attended_at, notes
         FROM event_registrations
        WHERE event_id = ? AND user_id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
      [eventId, userId]
    )
    .then(([rows]) => rows[0] || null);
}

export async function upsertRegistration(connection, data) {
  await connection.execute(
    `INSERT INTO event_registrations (event_id, user_id, member_id, status, attended_at, notes)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       status = VALUES(status),
       attended_at = VALUES(attended_at),
       notes = VALUES(notes)`,
    [
      data.eventId,
      data.userId,
      data.memberId || null,
      data.status || 'registered',
      data.attendedAt || null,
      data.notes || null
    ]
  );
  const [rows] = await connection.execute(
    'SELECT id, event_id, user_id, status, registered_at, attended_at FROM event_registrations WHERE event_id = ? AND user_id = ?',
    [data.eventId, data.userId]
  );
  return rows[0] || null;
}

export async function setRegistrationStatus(connection, id, status, attendedAt = null) {
  await connection.execute(
    'UPDATE event_registrations SET status = ?, attended_at = ? WHERE id = ?',
    [status, attendedAt, id]
  );
}

export function listAnnouncements(eventId, connection = pool) {
  return connection
    .execute(
      `SELECT id, event_id, title, body, published_at, created_by_user_id, created_at, updated_at,
              (SELECT name FROM users WHERE id = created_by_user_id) AS created_by_name
         FROM event_announcements
        WHERE event_id = ?
        ORDER BY published_at DESC, id DESC`,
      [eventId]
    )
    .then(([rows]) => rows);
}

export async function createAnnouncement(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO event_announcements (event_id, title, body, published_at, created_by_user_id)
     VALUES (?, ?, ?, ?, ?)`,
    [
      data.eventId,
      data.title,
      data.body,
      data.publishedAt || new Date().toISOString().slice(0, 19).replace('T', ' '),
      data.createdByUserId
    ]
  );
  return result.insertId;
}

export function findAnnouncementById(id, connection = pool) {
  return connection
    .execute(
      `SELECT id, event_id, title, body, published_at, created_by_user_id
         FROM event_announcements WHERE id = ? LIMIT 1`,
      [id]
    )
    .then(([rows]) => rows[0] || null);
}
