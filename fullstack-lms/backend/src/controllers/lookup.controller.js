import { asyncHandler } from '../utils/async-handler.js';
import { sendSuccess } from '../utils/response.js';
import { logAudit } from '../utils/audit.js';
import * as lookupModel from '../models/lookup.model.js';

export const list = asyncHandler(async (req, res) => {
  sendSuccess(res, await lookupModel.listLookup(req.params.type));
});

export const create = asyncHandler(async (req, res) => {
  const item = await lookupModel.createLookup(req.params.type, req.body);
  await logAudit({
    userId: req.user.id, action: 'LOOKUP_CREATED', entityType: req.params.type,
    entityId: item.id, details: req.body, ip: req.ip
  });
  sendSuccess(res, item, 201);
});
