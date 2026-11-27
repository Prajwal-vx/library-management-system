import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import { notFound } from '../utils/errors.js';
import * as equipmentModel from '../models/equipment.model.js';
import * as equipmentService from '../services/equipment.service.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);
const actor = (req) => ({ user: req.user, ip: req.ip });

export const listCategories = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const [rows, total] = await Promise.all([
    equipmentModel.listCategories(req.query, { limit, offset }),
    equipmentModel.countCategories(req.query)
  ]);
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const createCategory = asyncHandler(async (req, res) => {
  sendSuccess(res, await equipmentService.createCategory({ ...actor(req), body: req.body }), 201);
});

export const listAssets = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const [rows, total] = await Promise.all([
    equipmentModel.listAssets(req.query, { limit, offset }),
    equipmentModel.countAssets(req.query)
  ]);
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const createAsset = asyncHandler(async (req, res) => {
  sendSuccess(res, await equipmentService.createAsset({ ...actor(req), body: req.body }), 201);
});

export const issue = asyncHandler(async (req, res) => {
  const loan = await equipmentService.issueAsset({ id: req.params.id, ...actor(req), body: req.body });
  sendSuccess(res, loan, 201);
});

export const returnLoan = asyncHandler(async (req, res) => {
  const loan = await equipmentService.returnLoan({ id: req.params.id, ...actor(req), body: req.body });
  sendSuccess(res, loan);
});

export const listLoans = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const result = await equipmentService.listLoans({
    ...actor(req),
    filters: req.query,
    pagination: { limit, offset },
    options: isStaff(req.user) ? {} : { borrowerUserId: req.user.id }
  });
  sendSuccess(res, result.rows, 200, { pagination: buildPagination(page, limit, result.total) });
});

export const overdue = asyncHandler(async (req, res) => {
  sendSuccess(res, await equipmentService.overdueLoans());
});

export const assetHistory = asyncHandler(async (req, res) => {
  const asset = await equipmentModel.findAssetById(req.params.id);
  if (!asset) throw notFound('Equipment asset not found');
  sendSuccess(res, await equipmentModel.assetLoanHistory(req.params.id));
});
