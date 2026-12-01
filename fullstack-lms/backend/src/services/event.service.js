import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { toDbDateTime } from '../utils/dates.js';
import { isStaffRole } from '../middleware/roles.js';
import { redactEventRegistration } from '../utils/redact.js';
import * as eventModel from '../models/event.model.js';
import {
  CONFIRMED_STATUSES,
  eventCapacityStatus,
  summarizeRegistrations
} from './event.rules.js';

export { eventCapacityStatus, summarizeRegistrations } from './event.rules.js';

function parseDate(value) {
  if (value instanceof Date) return value;
  const text = String(value ?? '');
  const mysqlDateTime = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(text);
  return new Date(mysqlDateTime ? `${text.replace(' ', 'T')}Z` : text);
}

export async function createEvent({ body = {}, user, ip = null }) {
  return withTransaction(async (connection) => {
    const startsAt = toDbDateTime(body.starts_at);
    const endsAt = toDbDateTime(body.ends_at);
    if (parseDate(endsAt) < parseDate(startsAt)) throw badRequest('ends_at must be after starts_at');
    if (body.registration_deadline) {
      const deadline = toDbDateTime(body.registration_deadline);
      if (parseDate(deadline) > parseDate(startsAt)) {
        throw badRequest('registration_deadline must not be after starts_at');
      }
    }
    const id = await eventModel.createEvent(connection, {
      title: body.title,
      description: body.description,
      type: body.type || 'library_event',
      location: body.location,
      startsAt,
      endsAt,
      registrationDeadline: body.registration_deadline ? toDbDateTime(body.registration_deadline) : null,
      capacity: body.capacity || 0,
      waitlistEnabled: body.waitlist_enabled !== false,
      status: body.status || 'published',
      createdByUserId: user.id
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'EVENT_CREATED',
      entityType: 'event',
      entityId: id,
      details: { title: body.title, type: body.type || 'library_event', capacity: body.capacity || 0 },
      ip
    });
    return eventModel.findEventById(id, connection);
  });
}

async function loadEvent(id, model = eventModel) {
  const event = await model.findEventById(id);
  if (!event) throw notFound('Event not found');
  const [registrations, announcements] = await Promise.all([
    model.listRegistrations(id),
    model.listAnnouncements(id)
  ]);
  return {
    event: { ...event, capacity_status: eventCapacityStatus(event, registrations) },
    registrations,
    announcements,
    summary: summarizeRegistrations(registrations)
  };
}

/**
 * Signed-in members can see an event's capacity and their own registration,
 * but not other participants' names, emails, membership numbers or notes.
 */
export async function getEvent(id, viewer = null, model = eventModel) {
  const details = await loadEvent(id, model);
  if (isStaffRole(viewer?.role)) return details;
  return {
    ...details,
    registrations: details.registrations
      .filter((row) => viewer && row.user_id === viewer.id)
      .map(redactEventRegistration)
  };
}

export async function registerForEvent({ id, user, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM events WHERE id = ? FOR UPDATE', [id]);
    const event = await eventModel.findEventById(id, connection);
    if (!event) throw notFound('Event not found');
    if (event.status === 'cancelled') throw conflict('This event has been cancelled');
    if (event.status !== 'published') throw conflict('This event is not open for registration');
    if (event.registration_deadline && parseDate(event.registration_deadline) < new Date()) {
      throw conflict('The registration deadline has passed');
    }

    const registrations = await eventModel.listRegistrations(id, connection);
    const capacityStatus = eventCapacityStatus(event, registrations);
    if (capacityStatus === 'full') throw conflict('This event is full');
    const requestedStatus = capacityStatus === 'waitlist' ? 'waitlisted' : 'registered';

    const existing = await eventModel.findRegistration(id, user.id, connection, true);
    if (existing && CONFIRMED_STATUSES.includes(existing.status)) {
      throw conflict('You are already registered for this event');
    }
    if (existing && existing.status === 'waitlisted' && requestedStatus === 'waitlisted') {
      throw conflict('You are already on the waitlist for this event');
    }

    const registration = await eventModel.upsertRegistration(connection, {
      eventId: id,
      userId: user.id,
      memberId: user.member_id || null,
      status: requestedStatus,
      attendedAt: null,
      notes: null
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'EVENT_REGISTERED',
      entityType: 'event_registration',
      entityId: registration?.id || null,
      details: { event_id: id, status: requestedStatus },
      ip
    });
    const updated = await eventModel.listRegistrations(id, connection);
    return {
      registration,
      status: requestedStatus,
      capacity_status: eventCapacityStatus(event, updated),
      summary: summarizeRegistrations(updated)
    };
  });
}

export async function recordAttendance({ id, body = {}, user, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM events WHERE id = ? FOR UPDATE', [id]);
    const event = await eventModel.findEventById(id, connection);
    if (!event) throw notFound('Event not found');

    let userId = body.user_id || null;
    let memberId = body.member_id || null;
    if (!userId && memberId) {
      const [members] = await connection.execute('SELECT user_id FROM members WHERE id = ? LIMIT 1', [memberId]);
      if (!members.length) throw notFound('Member not found');
      userId = members[0].user_id;
    }
    if (!userId) throw badRequest('Provide user_id or member_id');
    if (!memberId) {
      const [members] = await connection.execute('SELECT id FROM members WHERE user_id = ? LIMIT 1', [userId]);
      memberId = members[0]?.id || null;
    }

    const status = body.status || 'attended';
    const attendedAt = status === 'attended' ? toDbDateTime(new Date()) : null;
    const existing = await eventModel.findRegistration(id, userId, connection, true);
    const registration = await eventModel.upsertRegistration(connection, {
      eventId: id,
      userId,
      memberId,
      status,
      attendedAt,
      notes: body.notes || null
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'EVENT_ATTENDANCE_RECORDED',
      entityType: 'event_registration',
      entityId: registration?.id || null,
      details: { event_id: id, participant_user_id: userId, status },
      ip
    });
    const updated = await eventModel.listRegistrations(id, connection);
    return {
      registration,
      summary: summarizeRegistrations(updated),
      capacity_status: eventCapacityStatus(event, updated)
    };
  });
}

export async function createAnnouncement({ id, body = {}, user, ip = null }) {
  return withTransaction(async (connection) => {
    const event = await eventModel.findEventById(id, connection);
    if (!event) throw notFound('Event not found');
    const announcementId = await eventModel.createAnnouncement(connection, {
      eventId: id,
      title: body.title,
      body: body.body,
      publishedAt: body.published_at ? toDbDateTime(body.published_at) : null,
      createdByUserId: user.id
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'EVENT_ANNOUNCEMENT_CREATED',
      entityType: 'event_announcement',
      entityId: announcementId,
      details: { event_id: id, title: body.title },
      ip
    });
    return eventModel.findAnnouncementById(announcementId, connection);
  });
}

export async function eventReport(id) {
  const detailed = await loadEvent(id);
  return {
    event: detailed.event,
    summary: detailed.summary,
    registrations: detailed.registrations,
    capacity_status: detailed.event.capacity_status
  };
}
