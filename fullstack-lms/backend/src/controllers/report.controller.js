import { asyncHandler } from '../utils/async-handler.js';
import { sendSuccess } from '../utils/response.js';
import { toCsv } from '../utils/csv.js';
import * as reportModel from '../models/report.model.js';

const filtersFrom = (query = {}) => ({
  from: query.from,
  to: query.to,
  status: query.status,
  limit: Number.parseInt(query.limit, 10) || 20
});

const dateText = (value) => (value ? new Date(value).toISOString() : '');

export const overdue = asyncHandler(async (req, res) => {
  sendSuccess(res, await reportModel.overdueBooks(200));
});

export const mostBorrowed = asyncHandler(async (req, res) => {
  const filters = filtersFrom(req.query);
  sendSuccess(res, await reportModel.mostBorrowed(filters, filters.limit));
});

export const fines = asyncHandler(async (req, res) => {
  const filters = filtersFrom(req.query);
  const [rows, summary] = await Promise.all([
    reportModel.fineCollection(filters),
    reportModel.fineSummary(filters)
  ]);
  sendSuccess(res, rows, 200, { summary });
});

export const finesCsv = asyncHandler(async (req, res) => {
  const filters = filtersFrom(req.query);
  const rows = await reportModel.fineCollection(filters);
  const csv = toCsv(rows, [
    { label: 'Fine ID', key: 'id' },
    { label: 'Member', key: 'member_name' },
    { label: 'Email', key: 'member_email' },
    { label: 'Membership No', key: 'membership_no' },
    { label: 'Book', key: 'book_title' },
    { label: 'ISBN', key: 'book_isbn' },
    { label: 'Reason', key: 'reason' },
    { label: 'Days Late', key: 'days_late' },
    { label: 'Amount', key: 'amount' },
    { label: 'Status', key: 'status' },
    { label: 'Issued At', value: (row) => dateText(row.issued_at) },
    { label: 'Paid At', value: (row) => dateText(row.paid_at) },
    { label: 'Payment Reference', key: 'payment_reference' }
  ]);

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="fine-collection-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});
