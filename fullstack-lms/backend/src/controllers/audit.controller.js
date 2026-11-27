import { asyncHandler } from '../utils/async-handler.js';
import { notFound } from '../utils/errors.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import { toCsv } from '../utils/csv.js';
import { toDbDateTime } from '../utils/dates.js';
import * as auditModel from '../models/audit.model.js';

const filtersFrom = (query = {}) => ({
  q: query.q,
  action: query.action,
  entity_type: query.entity_type,
  from: query.from ? toDbDateTime(query.from) : undefined,
  to: query.to ? toDbDateTime(query.to) : undefined
});

const dateText = (value) => (value ? new Date(value).toISOString() : '');
const detailsText = (value) => {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
};

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = filtersFrom(req.query);
  const [rows, total] = await Promise.all([
    auditModel.listAuditLogs(filters, { limit, offset }),
    auditModel.countAuditLogs(filters)
  ]);
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const exportCsv = asyncHandler(async (req, res) => {
  const filters = filtersFrom(req.query);
  const rows = await auditModel.listAuditLogs(filters, { limit: 1000, offset: 0 });
  const csv = toCsv(rows, [
    { label: 'ID', key: 'id' },
    { label: 'Timestamp', value: (row) => dateText(row.created_at) },
    { label: 'Actor', value: (row) => row.actor_name || row.user_id || '' },
    { label: 'Action', key: 'action' },
    { label: 'Entity Type', key: 'entity_type' },
    { label: 'Entity ID', key: 'entity_id' },
    { label: 'Details', value: (row) => detailsText(row.details) },
    { label: 'IP', key: 'ip' }
  ]);

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

export const get = asyncHandler(async (req, res) => {
  const row = await auditModel.findById(req.params.id);
  if (!row) throw notFound('Audit entry not found');
  sendSuccess(res, row);
});
