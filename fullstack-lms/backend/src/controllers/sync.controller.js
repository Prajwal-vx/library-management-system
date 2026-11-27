import { asyncHandler } from '../utils/async-handler.js';
import { sendSuccess } from '../utils/response.js';
import * as syncService from '../services/sync.service.js';

export const status = asyncHandler(async (req, res) => {
  sendSuccess(res, await syncService.getStatus(req.user.id));
});

export const events = asyncHandler(async (req, res) => {
  sendSuccess(res, await syncService.recordEvents({ userId: req.user.id, events: req.body.events }));
});
