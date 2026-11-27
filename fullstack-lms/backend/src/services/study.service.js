import { withTransaction } from '../db/pool.js';
import { toDate, toDbDateTime } from '../utils/dates.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { getNumberSetting } from './settings.service.js';
import * as studyModel from '../models/study.model.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);

function assertOwner(user, booking) {
  if (isStaff(user)) return;
  if (!user?.member_id || Number(user.member_id) !== Number(booking.member_id)) {
    throw forbidden('This booking belongs to another member');
  }
}

export function rooms(date = null) {
  return studyModel.roomsWithSeats(date);
}

export function availability(startAt, endAt) {
  if (!startAt || !endAt) throw badRequest('start_at and end_at are required');
  const start = toDbDateTime(startAt);
  const end = toDbDateTime(endAt);
  if (toDate(end).getTime() <= toDate(start).getTime()) {
    throw badRequest('end_at must be after start_at');
  }
  return studyModel.seatsWithBookings(start, end);
}

export function myBookings(memberId) {
  if (!memberId) throw badRequest('Member profile required');
  return studyModel.listMine(memberId);
}

export async function listBookings(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const [rows, total] = await Promise.all([
    studyModel.listBookings(filters, pagination),
    studyModel.countBookings(filters)
  ]);
  return { rows, total };
}

export function createBooking({ seatId, startAt, endAt, memberId, userId, ip = null }) {
  if (!memberId) throw badRequest('Member profile required');
  const start = toDbDateTime(startAt);
  const end = toDbDateTime(endAt);
  if (toDate(end).getTime() <= toDate(start).getTime()) {
    throw badRequest('end_at must be after start_at');
  }

  return withTransaction(async (connection) => {
    const seat = await studyModel.findSeat(seatId, connection);
    if (!seat) throw notFound('Study seat not found');
    if (seat.status !== 'available') throw conflict('This seat is under maintenance');

    const clash = await studyModel.overlapping(seatId, start, end, connection);
    if (clash) throw conflict('This seat is already booked for the requested time');

    const id = await studyModel.createBooking(connection, { seatId, memberId, startAt: start, endAt: end });
    await logAudit({
      connection,
      userId,
      action: 'STUDY_BOOKING_CREATED',
      entityType: 'study_booking',
      entityId: id,
      details: { seatId, memberId, startAt: start, endAt: end },
      ip
    });
    return studyModel.findById(id, connection);
  });
}

export function checkIn({ id, notes = null, user, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM study_bookings WHERE id = ? FOR UPDATE', [id]);
    const booking = await studyModel.findById(id, connection);
    if (!booking) throw notFound('Study booking not found');
    assertOwner(user, booking);
    if (booking.status !== 'booked') throw conflict('Only booked seats can be checked in');

    const graceMinutes = getNumberSetting('study_checkin_grace_minutes', 15, connection);
    const now = new Date();
    const start = toDate(booking.start_at);
    const deadline = new Date(start.getTime() + graceMinutes * 60_000);
    if (now.getTime() < start.getTime() || now.getTime() > deadline.getTime()) {
      throw conflict('Check-in is only available from the booking start time through the grace period');
    }

    await studyModel.checkIn(connection, id, toDbDateTime(now), notes);
    await logAudit({
      connection,
      userId: user?.id || null,
      action: 'STUDY_CHECKED_IN',
      entityType: 'study_booking',
      entityId: id,
      details: { seatId: booking.seat_id, graceMinutes },
      ip
    });
    return studyModel.findById(id, connection);
  });
}

export function cancel({ id, user, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM study_bookings WHERE id = ? FOR UPDATE', [id]);
    const booking = await studyModel.findById(id, connection);
    if (!booking) throw notFound('Study booking not found');
    assertOwner(user, booking);
    if (booking.status !== 'booked' || booking.checked_in_at) {
      throw conflict('A checked-in or closed booking cannot be cancelled');
    }

    await studyModel.cancel(connection, id);
    await logAudit({
      connection,
      userId: user?.id || null,
      action: 'STUDY_BOOKING_CANCELLED',
      entityType: 'study_booking',
      entityId: id,
      ip
    });
    return studyModel.findById(id, connection);
  });
}

export function release({ id, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM study_bookings WHERE id = ? FOR UPDATE', [id]);
    const booking = await studyModel.findById(id, connection);
    if (!booking) throw notFound('Study booking not found');
    if (!['booked', 'checked_in'].includes(booking.status)) {
      throw conflict('This booking is already closed');
    }

    const releasedAt = toDbDateTime(new Date());
    await studyModel.release(connection, id, releasedAt);
    await logAudit({
      connection,
      userId,
      action: 'STUDY_BOOKING_RELEASED',
      entityType: 'study_booking',
      entityId: id,
      details: { previousStatus: booking.status },
      ip
    });
    return studyModel.findById(id, connection);
  });
}

export function expire({ userId, ip = null }) {
  return withTransaction(async (connection) => {
    const graceMinutes = getNumberSetting('study_checkin_grace_minutes', 15, connection);
    const cutoff = toDbDateTime(new Date(Date.now() - graceMinutes * 60_000));
    const expired = await studyModel.expiredBookings(cutoff, connection);
    for (const booking of expired) {
      await studyModel.markExpired(connection, booking.id, cutoff);
    }
    await logAudit({
      connection,
      userId,
      action: 'STUDY_BOOKINGS_EXPIRED',
      entityType: 'study_booking',
      details: { expired: expired.length, graceMinutes },
      ip
    });
    return { expired: expired.length };
  });
}
