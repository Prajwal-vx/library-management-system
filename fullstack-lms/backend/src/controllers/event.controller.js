import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import { toCsv } from '../utils/csv.js';
import * as eventModel from '../models/event.model.js';
import * as eventService from '../services/event.service.js';

const actor = (req) => ({ user: req.user, ip: req.ip });

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const [rows, total] = await Promise.all([
    eventModel.listEvents(req.query, { limit, offset }),
    eventModel.countEvents(req.query)
  ]);
  const details = await Promise.all(
    rows.map(async (row) => {
      const registrations = await eventModel.listRegistrations(row.id);
      return {
        ...row,
        capacity_status: eventService.eventCapacityStatus(row, registrations),
        registration_summary: eventService.summarizeRegistrations(registrations)
      };
    })
  );
  sendSuccess(res, details, 200, { pagination: buildPagination(page, limit, total) });
});

export const get = asyncHandler(async (req, res) => {
  sendSuccess(res, await eventService.getEvent(req.params.id, req.user));
});

export const create = asyncHandler(async (req, res) => {
  sendSuccess(res, await eventService.createEvent({ ...actor(req), body: req.body }), 201);
});

export const register = asyncHandler(async (req, res) => {
  sendSuccess(res, await eventService.registerForEvent({ id: req.params.id, ...actor(req) }), 201);
});

export const attendance = asyncHandler(async (req, res) => {
  sendSuccess(res, await eventService.recordAttendance({ id: req.params.id, ...actor(req), body: req.body }));
});

export const listAnnouncements = asyncHandler(async (req, res) => {
  await eventService.getEvent(req.params.id);
  sendSuccess(res, await eventModel.listAnnouncements(req.params.id));
});

export const createAnnouncement = asyncHandler(async (req, res) => {
  sendSuccess(
    res,
    await eventService.createAnnouncement({ id: req.params.id, ...actor(req), body: req.body }),
    201
  );
});

export const report = asyncHandler(async (req, res) => {
  sendSuccess(res, await eventService.eventReport(req.params.id));
});

export const reportCsv = asyncHandler(async (req, res) => {
  const data = await eventService.eventReport(req.params.id);
  const csv = toCsv(data.registrations, [
    { label: 'Registration ID', key: 'id' },
    { label: 'Event', value: () => data.event.title },
    { label: 'Participant', key: 'user_name' },
    { label: 'Email', key: 'user_email' },
    { label: 'Membership No', key: 'membership_no' },
    { label: 'Role', key: 'user_role' },
    { label: 'Status', key: 'status' },
    { label: 'Registered At', key: 'registered_at' },
    { label: 'Attended At', key: 'attended_at' }
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="event-${req.params.id}-participation-${new Date().toISOString().slice(0, 10)}.csv"`
  );
  res.send(csv);
});
