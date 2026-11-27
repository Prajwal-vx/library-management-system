import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as helpdeskService from '../services/helpdesk.service.js';

const filtersFor = (query) => ({
  status: query.status,
  category: query.category,
  priority: query.priority,
  q: query.q,
  from: query.from,
  to: query.to
});

export const index = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await helpdeskService.listTicketRows(
    filtersFor(req.query),
    { limit, offset },
    req.user
  );
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const listCategories = asyncHandler(async (req, res) => {
  sendSuccess(res, helpdeskService.categories());
});

export const show = asyncHandler(async (req, res) => {
  sendSuccess(res, await helpdeskService.getTicketDetail(req.params.id, req.user));
});

export const create = asyncHandler(async (req, res) => {
  sendSuccess(res, await helpdeskService.createTicket({
    subject: req.body.subject,
    body: req.body.body,
    category: req.body.category,
    priority: req.body.priority || 'normal',
    userId: req.user.id,
    memberId: req.user.member_id || null,
    ip: req.ip
  }), 201);
});

export const addComment = asyncHandler(async (req, res) => {
  sendSuccess(res, await helpdeskService.addComment({
    id: req.params.id,
    body: req.body.body,
    user: req.user,
    ip: req.ip
  }), 201);
});

export const assign = asyncHandler(async (req, res) => {
  sendSuccess(res, await helpdeskService.assignTicket({
    id: req.params.id,
    assignedToUserId: req.body.assignee_user_id,
    note: req.body.note || null,
    actorRole: req.user.role,
    userId: req.user.id,
    ip: req.ip
  }));
});

export const updateStatus = asyncHandler(async (req, res) => {
  sendSuccess(res, await helpdeskService.updateStatus({
    id: req.params.id,
    status: req.body.status,
    note: req.body.note || null,
    actorRole: req.user.role,
    userId: req.user.id,
    ip: req.ip
  }));
});
