import { withTransaction } from '../db/pool.js';
import { toDate } from '../utils/dates.js';
import { getSettings } from './settings.service.js';
import { notifyUsers } from './notification.service.js';
import * as streakModel from '../models/streak.model.js';

const THRESHOLD_SETTINGS = {
  streak_weeks: 'streak_badge_bookworm_weeks',
  on_time_returns: 'streak_badge_ontime_returns',
  genres: 'streak_badge_genres'
};
const DEFAULT_THRESHOLDS = {
  active_weeks: 1,
  streak_weeks: 4,
  on_time_returns: 5,
  genres: 3,
  books_read: 100
};

function settingNumber(settings, key, fallback) {
  const value = Number(settings?.[key]);
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : fallback;
}

function weekStart(value) {
  const date = toDate(value);
  const offset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}

function addWeek(monday) {
  const date = new Date(`${monday}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 7);
  return date.toISOString().slice(0, 10);
}

function parseCriteria(value) {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' ? value : {};
}

/** Consecutive Monday weeks ending at the most recent active week. */
export function computeStreak(weekValues) {
  const weeks = [...new Set(weekValues.filter(Boolean))].sort();
  if (!weeks.length) {
    return { currentWeeks: 0, longestWeeks: 0, totalActiveWeeks: 0, lastActiveWeek: null };
  }

  let currentWeeks = 1;
  let longestWeeks = 1;
  for (let index = 1; index < weeks.length; index += 1) {
    if (weeks[index] === addWeek(weeks[index - 1])) {
      currentWeeks += 1;
    } else {
      currentWeeks = 1;
    }
    longestWeeks = Math.max(longestWeeks, currentWeeks);
  }

  return {
    currentWeeks,
    longestWeeks,
    totalActiveWeeks: weeks.length,
    lastActiveWeek: weeks[weeks.length - 1]
  };
}

function emptyStats() {
  return { weeks: [], onTimeReturns: 0, returnedLoans: 0, categories: new Set() };
}

function summarizeActivity(loans) {
  const byMember = new Map();
  for (const loan of loans) {
    const memberId = Number(loan.member_id);
    if (!byMember.has(memberId)) byMember.set(memberId, emptyStats());
    const stats = byMember.get(memberId);

    // A borrow counts as activity in the week the copy was issued.
    if (loan.issued_at) stats.weeks.push(weekStart(loan.issued_at));
    if (loan.category_id !== null && loan.category_id !== undefined) {
      stats.categories.add(Number(loan.category_id));
    }

    if (!loan.returned_at) continue;
    stats.returnedLoans += 1;
    const returnedAt = toDate(loan.returned_at);
    const dueAt = loan.due_at ? toDate(loan.due_at) : null;
    const onTime = loan.status !== 'lost' && dueAt && returnedAt <= dueAt;
    if (onTime) {
      stats.onTimeReturns += 1;
      // An on-time return counts as activity in the week it was returned.
      stats.weeks.push(weekStart(loan.returned_at));
    }
  }
  return byMember;
}

function thresholdFor(criteria, settings) {
  const type = criteria.type;
  if (THRESHOLD_SETTINGS[type]) {
    return settingNumber(settings, THRESHOLD_SETTINGS[type], DEFAULT_THRESHOLDS[type] || 1);
  }
  const configured = Number(criteria.value);
  return Number.isFinite(configured) && configured > 0
    ? Math.trunc(configured)
    : DEFAULT_THRESHOLDS[type] || 1;
}

function metricFor(type, stats, streak) {
  if (type === 'active_weeks') return streak.totalActiveWeeks;
  if (type === 'streak_weeks') return streak.longestWeeks;
  if (type === 'on_time_returns') return stats.onTimeReturns;
  if (type === 'genres') return stats.categories.size;
  if (type === 'books_read') return stats.returnedLoans;
  return 0;
}

function badgeCriteriaMet(badge, stats, streak, settings) {
  const criteria = parseCriteria(badge.criteria_json);
  return metricFor(criteria.type, stats, streak) >= thresholdFor(criteria, settings);
}

function normalizeStreak(row, memberId) {
  return {
    member_id: Number(memberId),
    current_weeks: Number(row?.current_weeks || 0),
    longest_weeks: Number(row?.longest_weeks || 0),
    total_active_weeks: Number(row?.total_active_weeks || 0),
    last_active_week: row?.last_active_week || null,
    updated_at: row?.updated_at || null
  };
}

function formatBadge(badge, earnedIds) {
  return {
    id: Number(badge.id),
    badge_key: badge.badge_key,
    label: badge.label,
    description: badge.description || null,
    icon: badge.icon || null,
    criteria: parseCriteria(badge.criteria_json),
    sort_order: Number(badge.sort_order || 0),
    earned: earnedIds.has(Number(badge.id))
  };
}

export async function getStreakOverview(memberId) {
  const [streak, badges, earnedIds] = await Promise.all([
    streakModel.findStreak(memberId),
    streakModel.listBadges(),
    streakModel.earnedBadgeIds(memberId)
  ]);
  const formatted = badges.map((badge) => formatBadge(badge, earnedIds));
  return {
    streak: normalizeStreak(streak, memberId),
    badges: formatted,
    earned_badges: formatted.filter((badge) => badge.earned).length,
    total_badges: formatted.length
  };
}

export async function getBadgeCatalog(memberId = null) {
  const [badges, earnedIds] = await Promise.all([
    streakModel.listBadges(),
    memberId ? streakModel.earnedBadgeIds(memberId) : Promise.resolve(new Set())
  ]);
  return badges.map((badge) => formatBadge(badge, earnedIds));
}

export async function getLeaderboard(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  const monthStart = `${month}-01`;
  const monthEnd = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10);
  const [rows, monthlyActivity] = await Promise.all([
    streakModel.leaderboardRows(),
    streakModel.activeWeeksByMonth(monthStart, monthEnd)
  ]);

  return rows
    .sort((left, right) =>
      Number(right.current_weeks) - Number(left.current_weeks) ||
      Number(right.total_active_weeks) - Number(left.total_active_weeks) ||
      String(left.name).localeCompare(String(right.name)) ||
      Number(left.member_id) - Number(right.member_id)
    )
    .map((row, index) => ({
      rank: index + 1,
      member_id: Number(row.member_id),
      name: row.name,
      membership_no: row.membership_no,
      current_weeks: Number(row.current_weeks || 0),
      longest_weeks: Number(row.longest_weeks || 0),
      total_active_weeks: Number(row.total_active_weeks || 0),
      active_weeks_in_month: monthlyActivity.get(Number(row.member_id)) || 0,
      badges_count: Number(row.badge_count || 0)
    }));
}

export async function recalculateAllStreaks() {
  const notifications = [];
  const summary = await withTransaction(async (connection) => {
    const settings = await getSettings(connection);
    const [members, loans, badges] = await Promise.all([
      streakModel.activeMembers(connection),
      streakModel.streakActivity(connection),
      streakModel.listBadges(connection)
    ]);
    const statsByMember = summarizeActivity(loans);

    let updated = 0;
    let badgesAwarded = 0;
    for (const member of members) {
      const memberId = Number(member.member_id);
      const stats = statsByMember.get(memberId) || emptyStats();
      const streak = computeStreak(stats.weeks);
      const previous = await streakModel.findStreak(memberId, connection);

      if (
        !previous ||
        Number(previous.current_weeks) !== streak.currentWeeks ||
        Number(previous.longest_weeks) !== streak.longestWeeks ||
        Number(previous.total_active_weeks) !== streak.totalActiveWeeks ||
        (previous.last_active_week || null) !== streak.lastActiveWeek
      ) {
        await streakModel.upsertStreak(connection, { memberId, ...streak });
        updated += 1;
      }

      for (const badge of badges) {
        if (!badgeCriteriaMet(badge, stats, streak, settings)) continue;
        const inserted = await streakModel.awardBadge(connection, memberId, badge.id);
        if (!inserted) continue;
        badgesAwarded += 1;
        notifications.push({ userId: member.user_id, label: badge.label });
      }
    }

    return { processed: members.length, updated, badges_awarded: badgesAwarded };
  });

  for (const notification of notifications) {
    await notifyUsers(null, [notification.userId], {
      title: 'New badge unlocked',
      body: `You earned the "${notification.label}" badge.`,
      type: 'badge',
      relatedEntityType: 'member'
    });
  }

  return summary;
}
