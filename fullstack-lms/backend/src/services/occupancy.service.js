import { withTransaction } from '../db/pool.js';
import { badRequest, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { toDbDateTime } from '../utils/dates.js';
import { buildPagination, parsePagination } from '../utils/response.js';
import * as occupancyModel from '../models/occupancy.model.js';
import * as studyModel from '../models/study.model.js';
import { checkIn as checkInBooking } from './study.service.js';

const CLOSED_STATUSES = new Set(['released', 'expired', 'cancelled', 'completed']);

function count(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

function timeValue(value) {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  const text = String(value);
  const parsed = Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text) ? `${text.replace(' ', 'T')}Z` : text);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isActiveCheckin(booking) {
  if (!booking || typeof booking !== 'object') return false;
  const status = String(booking.status || '').toLowerCase();
  if (CLOSED_STATUSES.has(status)) return false;
  return status === 'checked_in' || Boolean(booking.checked_in_at);
}

function normaliseBookings(bookings) {
  if (!Array.isArray(bookings)) return [];
  return bookings.filter(isActiveCheckin);
}

function normaliseSensors(sensors) {
  if (!Array.isArray(sensors)) return [];
  return sensors
    .filter((reading) => reading && typeof reading === 'object' && reading.occupant_count !== undefined)
    .map((reading) => ({
      occupant_count: count(reading.occupant_count),
      is_estimate: reading.is_estimate !== false && reading.estimate !== false,
      recorded_at: reading.recorded_at || reading.created_at || null
    }))
    .sort((left, right) => timeValue(left.recorded_at) - timeValue(right.recorded_at));
}

/**
 * Privacy-safe occupancy aggregation. The returned object is built from
 * primitives only: no member names, member IDs or booking IDs can leak into
 * a public/student response. Check-in data is voluntary, so it is labelled as
 * an estimate; a sensor reading may be marked exact with `is_estimate: false`.
 */
export function occupancySummary(bookings = [], sensors = [], capacity = 0) {
  const checkins = normaliseBookings(bookings);
  const readings = normaliseSensors(sensors);
  const latest = readings.length ? readings[readings.length - 1] : null;
  const cap = count(capacity);
  const rawOccupied = latest ? latest.occupant_count : checkins.length;
  const occupied = Math.min(cap, rawOccupied);

  // Only counts, source and estimate are published. Timestamps, member
  // identifiers and booking identifiers are deliberately excluded so a
  // response can never be correlated back to an individual visitor.
  return {
    capacity: cap,
    occupied,
    available: Math.max(0, cap - occupied),
    occupancy_rate: cap > 0 ? Math.round((occupied / cap) * 100) : 0,
    checkin_count: checkins.length,
    sensor_count: readings.length,
    source: latest ? 'sensor' : 'checkin',
    estimate: latest ? latest.is_estimate : true
  };
}

function summaryForRoom(room, checkins = [], sensors = []) {
  const roomId = Number(room.id ?? room.room_id);
  const roomCheckins = checkins.filter((item) => Number(item.room_id) === roomId);
  const roomSensors = sensors.filter((item) => Number(item.room_id) === roomId);
  return {
    room_id: roomId,
    room_name: room.name || room.room_name || `Room ${roomId}`,
    source: roomSensors.length ? 'sensor' : 'checkin',
    ...occupancySummary(roomCheckins, roomSensors, room.capacity)
  };
}

export async function currentSummaries(roomId = null) {
  const [rooms, checkins, sensors] = await Promise.all([
    occupancyModel.activeRooms(),
    occupancyModel.activeCheckinCounts(),
    occupancyModel.latestSensorReadings()
  ]);
  const visibleRooms = roomId === null ? rooms : rooms.filter((room) => Number(room.id) === Number(roomId));
  return visibleRooms.map((room) => summaryForRoom(room, checkins, sensors));
}

export async function roomSummary(roomId) {
  const room = await occupancyModel.findRoom(roomId);
  if (!room) throw notFound('Study room not found');
  return summaryForRoom(room);
}

/**
 * Voluntary check-in reuses the existing study booking workflow. The detailed
 * booking (which contains member data) is intentionally discarded; callers
 * only receive the privacy-safe room summary.
 */
export async function checkIn({ bookingId, user, ip = null }) {
  const booking = await studyModel.findById(bookingId);
  if (!booking) throw notFound('Study booking not found');
  await checkInBooking({ id: bookingId, user, ip });
  const summary = await roomSummary(booking.room_id);
  await logAudit({
    userId: user?.id || null,
    action: 'OCCUPANCY_CHECKIN_RECORDED',
    entityType: 'study_booking',
    entityId: bookingId,
    details: { room_id: booking.room_id },
    ip
  });
  return summary;
}

export function recordSensor({ roomId, sensorRef, occupantCount, isEstimate = true, recordedAt = null, notes = null, userId, ip = null }) {
  return withTransaction(async (connection) => {
    const room = await occupancyModel.findRoom(roomId, connection);
    if (!room) throw notFound('Study room not found');
    const capturedAt = recordedAt ? toDbDateTime(recordedAt) : new Date().toISOString().slice(0, 19).replace('T', ' ');
    const id = await occupancyModel.insertSensorReading(connection, {
      roomId,
      sensorRef,
      occupantCount,
      isEstimate,
      recordedAt: capturedAt,
      userId,
      notes
    });
    await logAudit({
      connection,
      userId,
      action: 'OCCUPANCY_SENSOR_RECORDED',
      entityType: 'occupancy_sensor_reading',
      entityId: id,
      details: { room_id: roomId, sensor_ref: sensorRef, occupant_count: occupantCount, is_estimate: isEstimate },
      ip
    });
    return {
      id,
      room_id: Number(roomId),
      occupant_count: occupantCount,
      is_estimate: Boolean(isEstimate),
      recorded_at: capturedAt
    };
  });
}

export function createSnapshot({ roomId, userId, ip = null }) {
  return withTransaction(async (connection) => {
    const room = await occupancyModel.findRoom(roomId, connection);
    if (!room) throw notFound('Study room not found');
    const roomCheckins = await occupancyModel.activeCheckinCounts(connection);
    const roomSensors = await occupancyModel.latestSensorReadings(connection);
    const summary = summaryForRoom(room, roomCheckins, roomSensors);
    const capturedAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const id = await occupancyModel.insertSnapshot(connection, {
      roomId,
      source: summary.source,
      occupied: summary.occupied,
      capacity: summary.capacity,
      available: summary.available,
      occupancyRate: summary.occupancy_rate,
      estimate: summary.estimate,
      checkinCount: summary.checkin_count,
      sensorCount: summary.sensor_count,
      capturedAt,
      userId
    });
    await logAudit({
      connection,
      userId,
      action: 'OCCUPANCY_SNAPSHOT_CREATED',
      entityType: 'occupancy_snapshot',
      entityId: id,
      details: { room_id: roomId, source: summary.source, estimate: summary.estimate },
      ip
    });
    return occupancyModel.findSnapshot(id, connection);
  });
}

export async function snapshots(query = {}) {
  const pagination = parsePagination(query);
  const filters = {
    room_id: query.room_id ? Number(query.room_id) : null,
    source: query.source || null
  };
  const [rows, total] = await Promise.all([
    occupancyModel.listSnapshots(filters, pagination),
    occupancyModel.countSnapshots(filters)
  ]);
  return { rows, total, pagination: buildPagination(pagination.page, pagination.limit, total) };
}

export function validateRoomId(roomId) {
  const parsed = Number(roomId);
  if (!Number.isInteger(parsed) || parsed < 1) throw badRequest('room_id must be a positive integer');
  return parsed;
}
