import { asyncHandler } from '../utils/async-handler.js';
import { forbidden } from '../utils/errors.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as readingListService from '../services/reading-list.service.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await readingListService.list(
    { status: req.query.status },
    { limit, offset }
  );
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const detail = asyncHandler(async (req, res) => {
  sendSuccess(res, await readingListService.detail(req.params.id));
});

export const create = asyncHandler(async (req, res) => {
  const list = await readingListService.createList({
    title: req.body.title,
    description: req.body.description,
    listType: req.body.list_type,
    status: req.body.status,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, list, 201);
});

export const update = asyncHandler(async (req, res) => {
  const list = await readingListService.updateList({
    id: req.params.id,
    title: req.body.title,
    description: req.body.description,
    listType: req.body.list_type,
    status: req.body.status,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, list);
});

export const addItem = asyncHandler(async (req, res) => {
  const list = await readingListService.addItem({
    id: req.params.id,
    bookId: req.body.book_id,
    sortOrder: req.body.sort_order,
    isRequired: req.body.is_required,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, list, 201);
});

export const removeItem = asyncHandler(async (req, res) => {
  const list = await readingListService.removeItem({
    id: req.params.id,
    itemId: req.params.itemId,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, list);
});

export const reserveAll = asyncHandler(async (req, res) => {
  const memberId = req.body.member_id ? Number(req.body.member_id) : Number(req.user.member_id);
  if (memberId !== Number(req.user.member_id)) throw forbidden('You can only reserve for yourself');
  const result = await readingListService.reserveAll({
    id: req.params.id,
    memberId,
    requestedBy: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, result);
});
