import { asyncHandler } from '../utils/async-handler.js';
import { sendSuccess } from '../utils/response.js';
import * as preferenceService from '../services/preference.service.js';

export const get = asyncHandler(async (req, res) => {
  sendSuccess(res, await preferenceService.getPreferences(req.user.id));
});

export const save = asyncHandler(async (req, res) => {
  sendSuccess(res, await preferenceService.savePreferences(req.user.id, req.body.theme, req.body.language));
});
