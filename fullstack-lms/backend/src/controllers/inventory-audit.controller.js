import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import { toCsv } from '../utils/csv.js';
import * as auditService from '../services/inventory-audit.service.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await auditService.listAudits({
    filters: {
      status: req.query.status,
      shelf_id: req.query.shelf_id,
      q: req.query.q
    },
    pagination: { limit, offset }
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const get = asyncHandler(async (req, res) => {
  sendSuccess(res, await auditService.getAudit(req.params.id));
});

export const create = asyncHandler(async (req, res) => {
  const audit = await auditService.createAudit({
    title: req.body.title,
    shelfId: req.body.shelf_id,
    notes: req.body.notes,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, audit, 201);
});

export const addScans = asyncHandler(async (req, res) => {
  const result = await auditService.addScans({
    auditId: req.params.id,
    scans: req.body.scans,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, result, 201);
});

export const analyze = asyncHandler(async (req, res) => {
  const result = await auditService.analyzeAudit({
    auditId: req.params.id,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, result);
});

export const findings = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await auditService.listFindings({
    auditId: req.params.id,
    filters: { status: req.query.status, finding_type: req.query.finding_type },
    pagination: { limit, offset }
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const verify = asyncHandler(async (req, res) => {
  const finding = await auditService.verifyFinding({
    findingId: req.params.id,
    decision: req.body.decision,
    notes: req.body.notes,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, finding);
});

export const reportCsv = asyncHandler(async (req, res) => {
  const rows = await auditService.reportRows(req.params.id);
  const csv = toCsv(rows, [
    { label: 'Finding ID', key: 'id' },
    { label: 'Type', key: 'finding_type' },
    { label: 'Severity', key: 'severity' },
    { label: 'Barcode', key: 'barcode' },
    { label: 'Title', key: 'book_title' },
    { label: 'Status', key: 'status' },
    { label: 'Expected', value: (row) => (row.expected ? JSON.stringify(row.expected) : '') },
    { label: 'Observed', value: (row) => (row.observed ? JSON.stringify(row.observed) : '') },
    { label: 'Details', key: 'details' },
    { label: 'Verified by', key: 'verified_by_name' },
    { label: 'Verified at', value: (row) => (row.verified_at ? new Date(row.verified_at).toISOString() : '') }
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="inventory-audit-${req.params.id}.csv"`);
  res.send(csv);
});
