import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import { notFound } from '../utils/errors.js';
import { toCsv } from '../utils/csv.js';
import { toDbDateTime } from '../utils/dates.js';
import * as acquisitionModel from '../models/acquisition.model.js';
import * as acquisitionService from '../services/acquisition.service.js';

const filtersFrom = (query = {}) => ({
  status: query.status,
  q: query.q,
  isbn: query.isbn,
  fiscal_year: query.fiscal_year,
  active: query.active
});

const reportFiltersFrom = (query = {}) => ({
  status: query.status,
  from: query.from ? toDbDateTime(query.from) : null,
  to: query.to ? toDbDateTime(query.to) : null
});

const actor = (req) => ({ user: req.user, ip: req.ip });

export const listSuggestions = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await acquisitionService.listSuggestions({
    ...actor(req),
    filters: filtersFrom(req.query),
    pagination: { limit, offset }
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const createSuggestion = asyncHandler(async (req, res) => {
  const suggestion = await acquisitionService.createSuggestion({ ...actor(req), body: req.body });
  sendSuccess(res, suggestion, 201);
});

export const listRequests = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await acquisitionService.listSuggestions({
    ...actor(req),
    filters: filtersFrom(req.query),
    pagination: { limit, offset },
    requests: true
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const review = asyncHandler(async (req, res) => {
  const request = await acquisitionService.reviewRequest({
    id: req.params.id,
    status: req.body.status,
    notes: req.body.notes,
    ...actor(req)
  });
  sendSuccess(res, request);
});

export const approve = asyncHandler(async (req, res) => {
  const request = await acquisitionService.approveRequest({ id: req.params.id, ...req.body, ...actor(req) });
  sendSuccess(res, request);
});

export const listSuppliers = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const [rows, total] = await Promise.all([
    acquisitionModel.listSuppliers(filtersFrom(req.query), { limit, offset }),
    acquisitionModel.countSuppliers(filtersFrom(req.query))
  ]);
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const createSupplier = asyncHandler(async (req, res) => {
  sendSuccess(res, await acquisitionService.createSupplier({ ...actor(req), body: req.body }), 201);
});

export const listBudgets = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const [rows, total] = await Promise.all([
    acquisitionModel.listBudgets({ limit, offset }, filtersFrom(req.query)),
    acquisitionModel.countBudgets(filtersFrom(req.query))
  ]);
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const createBudget = asyncHandler(async (req, res) => {
  sendSuccess(res, await acquisitionService.createBudget({ ...actor(req), body: req.body }), 201);
});

export const listPurchaseOrders = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const [rows, total] = await Promise.all([
    acquisitionModel.listPurchaseOrders(filtersFrom(req.query), { limit, offset }),
    acquisitionModel.countPurchaseOrders(filtersFrom(req.query))
  ]);
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const createPurchaseOrder = asyncHandler(async (req, res) => {
  sendSuccess(res, await acquisitionService.createPurchaseOrder({ ...actor(req), body: req.body }), 201);
});

export const purchaseOrderItems = asyncHandler(async (req, res) => {
  const order = await acquisitionModel.findPurchaseOrderById(req.params.id);
  if (!order) throw notFound('Purchase order not found');
  sendSuccess(res, await acquisitionModel.listPurchaseOrderItems(req.params.id));
});

export const listReceiving = asyncHandler(async (req, res) => {
  sendSuccess(res, await acquisitionModel.listReceivingRecords(req.query.purchase_order_id || null));
});

export const receive = asyncHandler(async (req, res) => {
  sendSuccess(res, await acquisitionService.receiveOrder({ ...actor(req), body: req.body }), 201);
});

export const report = asyncHandler(async (req, res) => {
  sendSuccess(res, await acquisitionService.acquisitionReport(reportFiltersFrom(req.query)));
});

export const reportCsv = asyncHandler(async (req, res) => {
  const { rows } = await acquisitionService.acquisitionReport(reportFiltersFrom(req.query));
  const csv = toCsv(rows, [
    { label: 'Request ID', key: 'request_id' },
    { label: 'Title', key: 'title' },
    { label: 'Author', key: 'author' },
    { label: 'ISBN', key: 'isbn' },
    { label: 'Request Status', key: 'request_status' },
    { label: 'Estimated Price', key: 'estimated_price' },
    { label: 'Requested Qty', key: 'requested_quantity' },
    { label: 'Fiscal Year', key: 'fiscal_year' },
    { label: 'Budget Scope', key: 'budget_scope' },
    { label: 'PO Number', key: 'po_number' },
    { label: 'PO Status', key: 'po_status' },
    { label: 'PO Total', key: 'total_amount' },
    { label: 'Supplier', key: 'supplier_name' },
    { label: 'Received Qty', key: 'received_quantity' },
    { label: 'Condition', key: 'condition_grade' },
    { label: 'Catalog Book ID', key: 'catalog_book_id' },
    { label: 'Catalog Title', key: 'catalog_title' }
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="acquisition-report-${new Date().toISOString().slice(0, 10)}.csv"`
  );
  res.send(csv);
});
