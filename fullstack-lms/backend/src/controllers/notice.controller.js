import { pool } from '../db/pool.js';
import { asyncHandler } from '../utils/async-handler.js';
import { badRequest, notFound } from '../utils/errors.js';
import { buildPagination, parsePagination, sendMessage, sendSuccess } from '../utils/response.js';
import { logAudit } from '../utils/audit.js';
import { toDbDateTime } from '../utils/dates.js';
import * as noticeModel from '../models/notice.model.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user.role);
const pinnedFilter = (value) => {
  if (value === undefined || value === null || value === '') return undefined;
  return value === true || value === 'true' || value === '1';
};

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const staff = isStaff(req.user);
  const filters = { type: req.query.type, q: req.query.q, pinned: pinnedFilter(req.query.pinned) };
  const [notices, total] = await Promise.all([
    noticeModel.listNotices(filters, { limit, offset }, {
      viewerMemberId: req.user.member_id,
      staff
    }),
    noticeModel.countNotices(filters, staff)
  ]);
  sendSuccess(res, notices, 200, { pagination: buildPagination(page, limit, total) });
});

export const events = asyncHandler(async (req, res) => {
  sendSuccess(res, await noticeModel.events(req.user.member_id));
});

export const create = asyncHandler(async (req, res) => {
  const id = await noticeModel.create(pool, {
    title: req.body.title,
    body: req.body.body,
    type: req.body.type,
    pinned: req.body.pinned,
    publishedAt: req.body.published_at ? toDbDateTime(req.body.published_at) : null,
    expiresAt: req.body.expires_at ? toDbDateTime(req.body.expires_at) : null,
    createdBy: req.user.id
  });
  await logAudit({
    userId: req.user.id,
    action: 'NOTICE_CREATED',
    entityType: 'notice',
    entityId: id,
    details: { title: req.body.title, type: req.body.type || 'announcement' },
    ip: req.ip
  });
  sendSuccess(res, await noticeModel.findById(id, req.user.member_id), 201);
});

export const update = asyncHandler(async (req, res) => {
  const notice = await noticeModel.findById(req.params.id, req.user.member_id);
  if (!notice) throw notFound('Notice not found');

  const fields = {};
  if (req.body.title !== undefined && req.body.title !== null) fields.title = req.body.title;
  if (req.body.body !== undefined && req.body.body !== null) fields.body = req.body.body;
  if (req.body.type !== undefined && req.body.type !== null) fields.type = req.body.type;
  if (req.body.pinned !== undefined && req.body.pinned !== null) fields.pinned = req.body.pinned ? 1 : 0;
  if (req.body.published_at !== undefined && req.body.published_at !== null) {
    fields.published_at = toDbDateTime(req.body.published_at);
  }
  if (req.body.expires_at !== undefined && req.body.expires_at !== null) {
    fields.expires_at = toDbDateTime(req.body.expires_at);
  }
  if (req.body.status !== undefined && req.body.status !== null) fields.status = req.body.status;

  await noticeModel.update(pool, req.params.id, fields);
  await logAudit({
    userId: req.user.id,
    action: 'NOTICE_UPDATED',
    entityType: 'notice',
    entityId: notice.id,
    details: { fields: Object.keys(fields) },
    ip: req.ip
  });
  sendSuccess(res, await noticeModel.findById(notice.id, req.user.member_id));
});

export const archive = asyncHandler(async (req, res) => {
  const notice = await noticeModel.findById(req.params.id, req.user.member_id);
  if (!notice) throw notFound('Notice not found');
  await noticeModel.archive(pool, notice.id);
  await logAudit({
    userId: req.user.id,
    action: 'NOTICE_ARCHIVED',
    entityType: 'notice',
    entityId: notice.id,
    details: { title: notice.title },
    ip: req.ip
  });
  sendMessage(res, 'Notice archived');
});

export const rsvp = asyncHandler(async (req, res) => {
  if (!req.user.member_id) throw badRequest('Member profile not found');
  const notice = await noticeModel.findById(req.params.id, req.user.member_id);
  if (!notice) throw notFound('Notice not found');

  const response = await noticeModel.upsertRsvp(
    pool,
    notice.id,
    req.user.member_id,
    req.body.status
  );
  await logAudit({
    userId: req.user.id,
    action: 'NOTICE_RSVP',
    entityType: 'notice',
    entityId: notice.id,
    details: { status: req.body.status },
    ip: req.ip
  });
  sendSuccess(res, response);
});
