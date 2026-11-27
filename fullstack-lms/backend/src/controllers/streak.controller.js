import { asyncHandler } from '../utils/async-handler.js';
import { badRequest } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';
import * as streakService from '../services/streak.service.js';

const isStaff = (user) => ['admin', 'librarian'].includes(user?.role);

function resolveMonth(value) {
  if (value === undefined || value === null || value === '') {
    return new Date().toISOString().slice(0, 7);
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(value))) {
    throw badRequest('month must be in YYYY-MM format');
  }
  return String(value);
}

async function overviewHandler(req, res) {
  if (!req.user.member_id) throw badRequest('Member profile required');
  sendSuccess(res, await streakService.getStreakOverview(req.user.member_id));
}

async function catalogHandler(req, res) {
  const memberId = isStaff(req.user) ? null : req.user.member_id;
  if (!isStaff(req.user) && !memberId) throw badRequest('Member profile required');
  sendSuccess(res, await streakService.getBadgeCatalog(memberId));
}

async function leaderboardHandler(req, res) {
  const month = resolveMonth(req.query.month);
  sendSuccess(res, await streakService.getLeaderboard(month), 200, { month });
}

export const me = asyncHandler(overviewHandler);
export const badges = asyncHandler(catalogHandler);
export const leaderboard = asyncHandler(leaderboardHandler);

/** Same router is mounted at /streaks, /badges and /leaderboard. */
export const index = asyncHandler(async (req, res) => {
  const baseUrl = String(req.baseUrl || '').replace(/\/+$/, '');
  if (baseUrl.endsWith('/badges')) return catalogHandler(req, res);
  if (baseUrl.endsWith('/leaderboard')) return leaderboardHandler(req, res);
  return overviewHandler(req, res);
});

export const recalculate = asyncHandler(async (req, res) => {
  sendSuccess(res, await streakService.recalculateAllStreaks());
});
