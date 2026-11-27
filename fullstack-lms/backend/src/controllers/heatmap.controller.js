import { asyncHandler } from '../utils/async-handler.js';
import { sendSuccess } from '../utils/response.js';
import * as heatmapService from '../services/heatmap.service.js';

const filtersFrom = (query = {}) => ({ from: query.from, to: query.to, limit: query.limit });

export const get = asyncHandler(async (req, res) => {
  sendSuccess(res, await heatmapService.getHeatmap(filtersFrom(req.query)));
});

export const createSnapshot = asyncHandler(async (req, res) => {
  sendSuccess(res, await heatmapService.snapshot(filtersFrom(req.query), req.user.id, req.ip));
});
