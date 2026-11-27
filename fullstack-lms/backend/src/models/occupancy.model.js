import { pool } from '../db/pool.js';

// Every SELECT below deliberately returns aggregate columns only. Member
// identifiers, names and booking IDs never leave this model for public reads.
export function activeRooms(connection = pool) {
  return connection.execute(
    `SELECT sr.id, sr.name, sr.description, sr.opening_time, sr.closing_time,
            COALESCE(SUM(CASE WHEN ss.status = 'available' THEN 1 ELSE 0 END), 0) AS capacity,
            COUNT(ss.id) AS seats_total
       FROM study_rooms sr
       LEFT JOIN study_seats ss ON ss.room_id = sr.id
      WHERE sr.status = 'active'
      GROUP BY sr.id, sr.name, sr.description, sr.opening_time, sr.closing_time
      ORDER BY sr.id ASC`
  ).then(([rows]) => rows.map((row) => ({
    ...row,
    capacity: Number(row.capacity || 0),
    seats_total: Number(row.seats_total || 0)
  })));
}

export function findRoom(roomId, connection = pool) {
  return connection.execute(
    `SELECT sr.id, sr.name,
            COALESCE(SUM(CASE WHEN ss.status = 'available' THEN 1 ELSE 0 END), 0) AS capacity
       FROM study_rooms sr
       LEFT JOIN study_seats ss ON ss.room_id = sr.id
      WHERE sr.id = ? AND sr.status = 'active'
      GROUP BY sr.id, sr.name
      LIMIT 1`,
    [roomId]
  ).then(([rows]) => rows[0] || null);
}

export function activeCheckinCounts(connection = pool) {
  return connection.execute(
    `SELECT ss.room_id,
            COUNT(*) AS checkin_count,
            MAX(sb.checked_in_at) AS as_of
       FROM study_bookings sb
       JOIN study_seats ss ON ss.id = sb.seat_id
       JOIN study_rooms sr ON sr.id = ss.room_id
      WHERE sb.status = 'checked_in'
        AND sb.checked_in_at IS NOT NULL
        AND sb.released_at IS NULL
        AND (sb.end_at IS NULL OR sb.end_at > NOW())
        AND sr.status = 'active'
      GROUP BY ss.room_id`
  ).then(([rows]) => rows.map((row) => ({
    room_id: Number(row.room_id),
    checkin_count: Number(row.checkin_count || 0),
    as_of: row.as_of || null
  })));
}

export function latestSensorReadings(connection = pool) {
  return connection.execute(
    `SELECT reading.room_id, reading.occupant_count, reading.is_estimate, reading.recorded_at
       FROM occupancy_sensor_readings reading
       JOIN (
         SELECT room_id, MAX(recorded_at) AS latest_at
           FROM occupancy_sensor_readings
          GROUP BY room_id
       ) latest
         ON latest.room_id = reading.room_id
        AND latest.latest_at = reading.recorded_at
       JOIN study_rooms sr ON sr.id = reading.room_id
      WHERE sr.status = 'active'
      ORDER BY reading.room_id ASC, reading.id DESC`
  ).then(([rows]) => rows.map((row) => ({
    room_id: Number(row.room_id),
    occupant_count: Number(row.occupant_count || 0),
    is_estimate: Boolean(row.is_estimate),
    recorded_at: row.recorded_at || null
  })));
}

export async function insertSensorReading(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO occupancy_sensor_readings
       (room_id, sensor_ref, occupant_count, is_estimate, recorded_at, recorded_by_user_id, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.roomId,
      data.sensorRef,
      data.occupantCount,
      data.isEstimate ? 1 : 0,
      data.recordedAt,
      data.userId,
      data.notes || null
    ]
  );
  return result.insertId;
}

export async function insertSnapshot(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO occupancy_snapshots
       (room_id, source, occupied, capacity, available, occupancy_rate, estimate,
        checkin_count, sensor_count, captured_at, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.roomId,
      data.source,
      data.occupied,
      data.capacity,
      data.available,
      data.occupancyRate,
      data.estimate ? 1 : 0,
      data.checkinCount,
      data.sensorCount,
      data.capturedAt,
      data.userId
    ]
  );
  return result.insertId;
}

export function findSnapshot(id, connection = pool) {
  return connection.execute(
    `SELECT id, room_id, source, occupied, capacity, available, occupancy_rate,
            estimate, checkin_count, sensor_count, captured_at
       FROM occupancy_snapshots WHERE id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}

export function listSnapshots(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const clauses = [];
  const params = [];
  if (filters.room_id) {
    clauses.push('room_id = ?');
    params.push(filters.room_id);
  }
  if (filters.source) {
    clauses.push('source = ?');
    params.push(filters.source);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return pool.execute(
    `SELECT id, room_id, source, occupied, capacity, available, occupancy_rate,
            estimate, checkin_count, sensor_count, captured_at
       FROM occupancy_snapshots ${where}
      ORDER BY captured_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...params, pagination.limit, pagination.offset]
  ).then(([rows]) => rows);
}

export async function countSnapshots(filters = {}) {
  const clauses = [];
  const params = [];
  if (filters.room_id) {
    clauses.push('room_id = ?');
    params.push(filters.room_id);
  }
  if (filters.source) {
    clauses.push('source = ?');
    params.push(filters.source);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const [rows] = await pool.execute(`SELECT COUNT(*) AS total FROM occupancy_snapshots ${where}`, params);
  return Number(rows[0]?.total || 0);
}
