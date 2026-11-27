import { asyncHandler } from '../utils/async-handler.js';
import { sendSuccess } from '../utils/response.js';
import * as accessibilityService from '../services/accessibility.service.js';

export const getPreferences = asyncHandler(async (req, res) => {
  sendSuccess(res, await accessibilityService.getPreferences(req.user.id));
});

export const savePreferences = asyncHandler(async (req, res) => {
  sendSuccess(res, await accessibilityService.savePreferences({
    userId: req.user.id,
    input: req.body,
    ip: req.ip
  }));
});

export const listFormats = asyncHandler(async (req, res) => {
  sendSuccess(res, await accessibilityService.listFormats({
    user: req.user,
    query: req.query
  }));
});

export const createFormat = asyncHandler(async (req, res) => {
  sendSuccess(res, await accessibilityService.createFormat({
    title: req.body.title,
    bookId: req.body.book_id || null,
    format: req.body.format,
    supportStatus: req.body.support_status || 'available',
    language: req.body.language || 'en',
    sourceUrl: req.body.source_url || null,
    legalBasis: req.body.legal_basis || null,
    notes: req.body.notes || null,
    metadata: req.body.metadata || null,
    actorRole: req.user.role,
    userId: req.user.id,
    ip: req.ip
  }), 201);
});
