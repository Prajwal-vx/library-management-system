import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as digitalService from '../services/digital-resource.service.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const { rows, total } = await digitalService.listResources({
    filters: {
      q: req.query.q,
      resource_type: req.query.resource_type,
      status: req.query.status,
      category_id: req.query.category_id,
      expiring: req.query.expiring === 'true' || req.query.expiring === '1'
    },
    pagination: { limit, offset }
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const get = asyncHandler(async (req, res) => {
  const resource = await digitalService.getResourceDetail({
    resourceId: req.params.id,
    user: req.user
  });
  sendSuccess(res, resource);
});

export const create = asyncHandler(async (req, res) => {
  const resource = await digitalService.createResource({
    data: req.body,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, resource, 201);
});

export const saveLicense = asyncHandler(async (req, res) => {
  const license = await digitalService.saveLicense({
    resourceId: req.params.id,
    data: req.body,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, license);
});

export const grantAccess = asyncHandler(async (req, res) => {
  const grant = await digitalService.createGrant({
    resourceId: req.params.id,
    data: req.body,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, grant, 201);
});

export const openViewer = asyncHandler(async (req, res) => {
  const descriptor = await digitalService.openViewer({
    resourceId: req.params.id,
    token: req.query.token,
    user: req.user,
    ip: req.ip,
    userAgent: String(req.headers['user-agent'] || '').slice(0, 255) || null
  });
  sendSuccess(res, descriptor);
});

export const closeSession = asyncHandler(async (req, res) => {
  const result = await digitalService.closeViewer({
    sessionId: req.params.id,
    user: req.user,
    ip: req.ip
  });
  sendSuccess(res, result);
});
