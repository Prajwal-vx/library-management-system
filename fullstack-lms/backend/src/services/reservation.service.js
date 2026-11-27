import { withTransaction } from '../db/pool.js';
import { addHours, toDbDateTime } from '../utils/dates.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { getSettings } from './settings.service.js';
import * as bookModel from '../models/book.model.js';
import * as memberModel from '../models/member.model.js';
import * as reservationModel from '../models/reservation.model.js';

export async function createReservation({ bookId, memberId, requestedBy, ip = null }) {
  return withTransaction(async (connection) => {
    const [locked] = await connection.execute('SELECT id, available_copies, is_active FROM books WHERE id = ? FOR UPDATE', [bookId]);
    if (!locked.length) throw notFound('Book not found');
    if (!locked[0].is_active) throw conflict('This book is no longer available for reservation');
    if (Number(locked[0].available_copies) > 0) {
      throw conflict('This book is currently available — borrow it instead of reserving it');
    }

    const member = await memberModel.findById(memberId, connection);
    if (!member || member.status !== 'active' || member.user_status !== 'active') {
      throw badRequest('Member is not active');
    }

    const existing = await reservationModel.activeForMemberBook(memberId, bookId, connection);
    if (existing) throw conflict('You already have an active reservation for this book');

    const position = await reservationModel.nextPosition(bookId, connection);
    const id = await reservationModel.create(connection, { bookId, memberId, position });
    await logAudit({
      connection,
      userId: requestedBy,
      action: 'RESERVATION_CREATED',
      entityType: 'reservation',
      entityId: id,
      details: { bookId, memberId, position },
      ip
    });
    return reservationModel.findById(id, connection);
  });
}

export async function cancelReservation({ id, userId, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM reservations WHERE id = ? FOR UPDATE', [id]);
    const reservation = await reservationModel.findById(id, connection);
    if (!reservation) throw notFound('Reservation not found');
    if (!['pending', 'ready'].includes(reservation.status)) {
      throw conflict('Only pending or ready reservations can be cancelled');
    }

    if (reservation.reserved_copy_id) {
      await bookModel.updateCopy(connection, reservation.reserved_copy_id, { status: 'available' });
    }
    await reservationModel.setStatus(connection, id, 'cancelled', {
      cancelledAt: toDbDateTime(new Date()),
      reservedCopyId: null
    });
    await reservationModel.compactQueue(reservation.book_id, connection);
    await logAudit({
      connection, userId, action: 'RESERVATION_CANCELLED', entityType: 'reservation', entityId: id, ip
    });
    return reservationModel.findById(id, connection);
  });
}

export async function promoteNextReservation(connection, bookId, now = new Date()) {
  const copy = await bookModel.findAvailableCopy(bookId, connection, true);
  if (!copy) return null;

  const reservation = await reservationModel.firstPending(bookId, connection);
  if (!reservation) return null;

  const settings = await getSettings(connection);
  const ttlHours = Number(settings.reservation_ttl_hours || 48);

  await bookModel.updateCopy(connection, copy.id, { status: 'reserved' });
  await reservationModel.setStatus(connection, reservation.id, 'ready', {
    notifiedAt: toDbDateTime(now),
    expiresAt: toDbDateTime(addHours(now, ttlHours)),
    reservedCopyId: copy.id
  });
  await logAudit({
    connection,
    userId: null,
    action: 'RESERVATION_READY',
    entityType: 'reservation',
    entityId: reservation.id,
    details: { bookId, copyId: copy.id, memberId: reservation.member_id },
    ip: null
  });
  return reservationModel.findById(reservation.id, connection);
}

export async function expireReadyReservations() {
  return withTransaction(async (connection) => {
    const expired = await reservationModel.expiredReady(connection);
    for (const reservation of expired) {
      const current = await reservationModel.findById(reservation.id, connection);
      if (current?.reserved_copy_id) {
        await bookModel.updateCopy(connection, current.reserved_copy_id, { status: 'available' });
      }
      await reservationModel.setStatus(connection, reservation.id, 'expired', { reservedCopyId: null });
      await reservationModel.compactQueue(reservation.book_id, connection);
    }
    return { expired: expired.length };
  });
}

export function assertCanManageReservation(user, reservation) {
  if (['admin', 'librarian'].includes(user.role)) return;
  if (!user.member_id || Number(user.member_id) !== Number(reservation.member_id)) {
    throw forbidden('This reservation belongs to another member');
  }
}
