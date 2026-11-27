import { asyncHandler } from '../utils/async-handler.js';
import { badRequest } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';
import * as readingDashboardService from '../services/reading-dashboard.service.js';

const yearFrom = (query) => Number.parseInt(query.year, 10) || new Date().getUTCFullYear();

export const get = asyncHandler(async (req, res) => {
  if (!req.user.member_id) throw badRequest('Member profile required');
  sendSuccess(res, await readingDashboardService.getReport(req.user.member_id, yearFrom(req.query)));
});

export const pdf = asyncHandler(async (req, res) => {
  if (!req.user.member_id) throw badRequest('Member profile required');
  const { buffer, filename } = await readingDashboardService.getPdfReport(
    req.user.member_id,
    yearFrom(req.query)
  );
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.end(buffer);
});
