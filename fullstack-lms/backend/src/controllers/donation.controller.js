import { asyncHandler } from '../utils/async-handler.js';
import { buildPagination, sendSuccess } from '../utils/response.js';
import * as donationService from '../services/donation.service.js';

function listFilters(query = {}) {
  return {
    status: query.status || null,
    offer_type: query.offer_type || null,
    q: query.q || null
  };
}

export const listOffers = asyncHandler(async (req, res) => {
  const { rows, total, pagination } = await donationService.listOffers({
    filters: listFilters(req.query),
    query: req.query,
    user: req.user
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(pagination.page, pagination.limit, total) });
});

export const createOffer = asyncHandler(async (req, res) => {
  const offer = await donationService.createOffer({
    memberId: req.user.member_id,
    title: req.body.title,
    author: req.body.author,
    isbn: req.body.isbn,
    conditionGrade: req.body.condition_grade,
    description: req.body.description,
    communityBookId: req.body.community_book_id,
    offerType: req.body.offer_type || 'donation',
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, offer, 201);
});

export const listInspections = asyncHandler(async (req, res) => {
  const { rows, total, pagination } = await donationService.listInspections(req.query);
  sendSuccess(res, rows, 200, { pagination: buildPagination(pagination.page, pagination.limit, total) });
});

export const inspect = asyncHandler(async (req, res) => {
  const offer = await donationService.inspectOffer({
    id: req.params.id,
    conditionGrade: req.body.condition_grade,
    recommendation: req.body.recommendation,
    notes: req.body.notes,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, offer, 201);
});

export const decide = asyncHandler(async (req, res) => {
  const policy = {};
  if (Array.isArray(req.body.allowed_grades)) policy.allowed_grades = req.body.allowed_grades;
  if (req.body.require_inspection !== undefined) policy.require_inspection = req.body.require_inspection;
  if (req.body.auto_reject_damaged !== undefined) policy.auto_reject_damaged = req.body.auto_reject_damaged;
  const offer = await donationService.decideOffer({
    id: req.params.id,
    decision: req.body.decision || null,
    notes: req.body.notes,
    policy,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, offer);
});

export const addInventory = asyncHandler(async (req, res) => {
  const item = await donationService.addToInventory({
    id: req.params.id,
    barcode: req.body.barcode,
    bookId: req.body.book_id,
    shelfId: req.body.shelf_id,
    tags: req.body.tags,
    conditionGrade: req.body.condition_grade,
    notes: req.body.notes,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, item, 201);
});

export const exchange = asyncHandler(async (req, res) => {
  const transaction = await donationService.recordExchange({
    offerId: req.body.offer_id,
    notes: req.body.notes,
    userId: req.user.id,
    ip: req.ip
  });
  sendSuccess(res, transaction, 201);
});

export const inventory = asyncHandler(async (req, res) => {
  const { rows, total, pagination } = await donationService.listInventory({
    filters: {
      source: req.query.source || null,
      status: req.query.status || null,
      q: req.query.q || null
    },
    query: req.query
  });
  sendSuccess(res, rows, 200, { pagination: buildPagination(pagination.page, pagination.limit, total) });
});
