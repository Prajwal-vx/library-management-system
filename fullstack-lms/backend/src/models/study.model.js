import { pool, query, queryOne } from '../db/pool.js';

const BOOKING_SELECT = `sb.id, sb.seat_id, sb.member_id, sb.start_at, sb.end_at, sb.status,
  sb.checked_in_at, sb.released_at, sb.notes, sb.created_at,
  ss.code AS seat_code, ss.status AS seat_status,
  sr.id AS room_id, sr.name AS room_name,
  u.name AS member_name, m.membership_no`;

const BOOKING_JOINS = `FROM study_bookings sb
  JOIN study_seats ss ON ss.id = sb.seat_id
  JOIN study_rooms sr ON sr.id = ss.room_id
  JOIN members m ON m.id = sb.member_id
  JOIN users u ON u.id = m.user_id`;

export function roomsWithSeats(date = null, connection = pool) {
  return connection.execute(
    `SELECT sr.id, sr.name, sr.description, sr.opening_time, sr.closing_time, sr.status,
            COUNT(ss.id) AS seats_total,
            COALESCE(SUM(CASE WHEN ss.status = 'available' THEN 1 ELSE 0 END), 0) AS seats_available,
            COUNT(sb.id) AS booked_count
       FROM study_rooms sr
       LEFT JOIN study_seats ss ON ss.room_id = sr.id
       LEFT JOIN study_bookings sb
         ON sb.seat_id = ss.id
        AND sb.status IN ('booked', 'checked_in')
        AND DATE(sb.start_at) = COALESCE(?, CURDATE())
      WHERE sr.status = 'active'
      GROUP BY sr.id, sr.name, sr.description, sr.opening_time, sr.closing_time, sr.status
      ORDER BY sr.id ASC`,
    [date]
  ).then(([rows]) => rows.map((row) => ({
    ...row,
    seats_total: Number(row.seats_total || 0),
    seats_available: Number(row.seats_available || 0),
    booked_count: Number(row.booked_count || 0)
  })));
}

export function seatsWithBookings(startAt, endAt, connection = pool) {
  return connection.execute(
    `SELECT ss.id, ss.room_id, ss.code, ss.status AS seat_status,
            sr.name AS room_name,
            (SELECT COUNT(*) FROM study_bookings sb
              WHERE sb.seat_id = ss.id
                AND sb.status IN ('booked', 'checked_in')
                AND sb.start_at < ? AND sb.end_at > ?) AS overlapping_count
       FROM study_seats ss
       JOIN study_rooms sr ON sr.id = ss.room_id
      WHERE sr.status = 'active' AND ss.status = 'available'
      ORDER BY sr.id ASC, ss.code ASC`,
    [startAt, endAt]
  ).then(([rows]) => rows.map((row) => ({
    ...row,
    overlapping_count: Number(row.overlapping_count || 0),
    is_available: Number(row.overlapping_count || 0) === 0
  })));
}

export async function listBookings(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const where = [];
  const params = [];
  if (filters.member_id) {
    where.push('sb.member_id = ?');
    params.push(filters.member_id);
  }
  if (filters.status) {
    where.push('sb.status = ?');
    params.push(filters.status);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return query(
    `SELECT ${BOOKING_SELECT} ${BOOKING_JOINS} ${clause}
      ORDER BY sb.start_at ASC, sb.id ASC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  );
}

export async function countBookings(filters = {}) {
  const where = [];
  const params = [];
  if (filters.member_id) {
    where.push('sb.member_id = ?');
    params.push(filters.member_id);
  }
  if (filters.status) {
    where.push('sb.status = ?');
    params.push(filters.status);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const row = await queryOne(`SELECT COUNT(*) AS total ${BOOKING_JOINS} ${clause}`, params);
  return Number(row?.total || 0);
}

export function listMine(memberId, limit = 100) {
  return query(
    `SELECT ${BOOKING_SELECT} ${BOOKING_JOINS}
      WHERE sb.member_id = ? ORDER BY sb.start_at DESC, sb.id DESC LIMIT ?`,
    [memberId, limit]
  );
}

export function findById(id, connection = pool) {
  return connection.execute(
    `SELECT ${BOOKING_SELECT} ${BOOKING_JOINS} WHERE sb.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function findSeat(seatId, connection = pool) {
  return connection.execute(
    `SELECT ss.id, ss.room_id, ss.code, ss.status, sr.name AS room_name
       FROM study_seats ss JOIN study_rooms sr ON sr.id = ss.room_id
      WHERE ss.id = ? LIMIT 1`,
    [seatId]
  ).then(([rows]) => rows[0] || null);
}

export function overlapping(seatId, startAt, endAt, connection = pool) {
  return connection.execute(
    `SELECT id FROM study_bookings
      WHERE seat_id = ? AND status IN ('booked', 'checked_in')
        AND start_at < ? AND end_at > ? LIMIT 1`,
    [seatId, startAt, endAt]
  ).then(([rows]) => rows[0] || null);
}

export async function createBooking(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO study_bookings (seat_id, member_id, start_at, end_at, status)
      VALUES (?, ?, ?, ?, 'booked')`,
    [data.seatId, data.memberId, data.startAt, data.endAt]
  );
  return result.insertId;
}

export async function checkIn(connection, id, checkedInAt, notes = null) {
  const [result] = await connection.execute(
    `UPDATE study_bookings
        SET status = 'checked_in', checked_in_at = ?, notes = COALESCE(?, notes)
      WHERE id = ? AND status = 'booked'`,
    [checkedInAt, notes || null, id]
  );
  return result.affectedRows > 0;
}

export async function cancel(connection, id) {
  const [result] = await connection.execute(
    `UPDATE study_bookings SET status = 'cancelled'
      WHERE id = ? AND status = 'booked' AND checked_in_at IS NULL`,
    [id]
  );
  return result.affectedRows > 0;
}

export async function release(connection, id, releasedAt) {
  const [result] = await connection.execute(
    `UPDATE study_bookings SET status = 'released', released_at = ?
      WHERE id = ? AND status IN ('booked', 'checked_in')`,
    [releasedAt, id]
  );
  return result.affectedRows > 0;
}

export function expiredBookings(cutoff, connection = pool) {
  return connection.execute(
    `SELECT id, seat_id, member_id FROM study_bookings
      WHERE status = 'booked' AND checked_in_at IS NULL AND start_at < ?`,
    [cutoff]
  ).then(([rows]) => rows);
}

export async function markExpired(connection, id, releasedAt) {
  const [result] = await connection.execute(
    `UPDATE study_bookings SET status = 'expired', released_at = ?
      WHERE id = ? AND status = 'booked'`,
    [releasedAt, id]
  );
  return result.affectedRows > 0;
}
