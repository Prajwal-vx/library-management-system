import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, parsePagination, sendSuccess } from '../utils/response.js';
import * as communityService from '../services/community.service.js';

export const list = asyncHandler(async (req, res) => {
  const { page, limit, offset } = parsePagination(req.query);
  const filters = {
    status: req.query.status,
    listing_type: req.query.listing_type,
    q: req.query.q
  };
  const { rows, total } = await communityService.list({ filters, pagination: { limit, offset }, user: req.user });
  sendSuccess(res, rows, 200, { pagination: buildPagination(page, limit, total) });
});

export const mine = asyncHandler(async (req, res) => {
  sendSuccess(res, await communityService.mine(req.user.member_id));
});

export const create = asyncHandler(async (req, res) => {
  const listing = await communityService.createListing({
    memberId: req.user.member_id,
    title: req.body.title,
    author: req.body.author,
    isbn: req.body.isbn,
    conditionGrade: req.body.condition_grade,
    listingType: req.body.listing_type,
    description: req.body.description,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, listing, 201);
});

export const decide = asyncHandler(async (req, res) => {
  const listing = await communityService.decideListing({
    id: req.params.id,
    status: req.body.status,
    decisionNotes: req.body.decision_notes,
    shelfId: req.body.shelf_id,
    tags: req.body.tags,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, listing);
});
