import { asyncHandler } from '../utils/async-handler.js';
import { badRequest } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';
import * as wishlistService from '../services/wishlist.service.js';

function memberIdFor(req) {
  if (!req.user.member_id) throw badRequest('Member profile required');
  return req.user.member_id;
}

export const list = asyncHandler(async (req, res) => {
  sendSuccess(res, await wishlistService.listWishlist(memberIdFor(req)));
});

export const add = asyncHandler(async (req, res) => {
  sendSuccess(res, await wishlistService.addWishlist(memberIdFor(req), req.body.book_id), 201);
});

export const remove = asyncHandler(async (req, res) => {
  sendSuccess(res, await wishlistService.removeWishlist(memberIdFor(req), req.params.bookId));
});

export const alerts = asyncHandler(async (req, res) => {
  sendSuccess(res, await wishlistService.listAlerts(memberIdFor(req)));
});

export const check = asyncHandler(async (req, res) => {
  sendSuccess(res, await wishlistService.checkAvailability());
});
