import { withTransaction } from '../db/pool.js';
import { logAudit } from '../utils/audit.js';
import { badRequest, notFound } from '../utils/errors.js';
import { getSettings } from './settings.service.js';
import * as trustModel from '../models/trust.model.js';

const TIERS = ['new', 'trusted', 'gold', 'platinum'];
const DEFAULT_LIMITS = { new: 2, trusted: 3, gold: 5, platinum: 8 };
const DEFAULT_THRESHOLDS = { trusted: 3, gold: 8, platinum: 15 };
const OUTCOMES = ['on_time', 'late', 'lost'];

function settingNumber(settings, key, fallback) {
  const value = Number(settings?.[key]);
  return Number.isFinite(value) ? value : fallback;
}

export function tierForPoints(points, settings = {}) {
  const value = Math.max(0, Number(points) || 0);
  for (const tier of ['platinum', 'gold', 'trusted']) {
    const threshold = settingNumber(settings, `trust_threshold_${tier}`, DEFAULT_THRESHOLDS[tier]);
    if (value >= threshold) return tier;
  }
  return 'new';
}

export function limitForTier(tier, settings = {}) {
  const key = TIERS.includes(tier) ? tier : 'new';
  return Math.max(0, Math.trunc(settingNumber(settings, `trust_limit_${key}`, DEFAULT_LIMITS[key])));
}

function deltaForOutcome(outcome, settings) {
  if (!OUTCOMES.includes(outcome)) {
    throw badRequest(`Invalid trust outcome: ${outcome}`);
  }
  if (outcome === 'on_time') {
    return Math.abs(settingNumber(settings, 'trust_points_on_time', 1));
  }
  if (outcome === 'late') {
    return -Math.abs(settingNumber(settings, 'trust_points_late', 2));
  }
  return -Math.abs(settingNumber(settings, 'trust_points_lost', 3));
}

function outcomeForLoan(loan) {
  if (loan.status === 'lost' || loan.return_condition === 'lost') return 'lost';
  const dueAt = loan.due_at ? new Date(loan.due_at) : null;
  const returnedAt = loan.returned_at ? new Date(loan.returned_at) : null;
  return dueAt && returnedAt && returnedAt > dueAt ? 'late' : 'on_time';
}

function parseDetails(value) {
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

/**
 * Apply the trust change for a single loan outcome. Callers pass an existing
 * transaction connection so the trust update is committed with the loan itself.
 */
export async function applyLoanOutcome(connection, { memberId, outcome, loanId = null, notes = null }) {
  const settings = await getSettings(connection);
  const delta = deltaForOutcome(outcome, settings);

  await connection.execute('SELECT id FROM members WHERE id = ? FOR UPDATE', [memberId]);
  const member = await trustModel.findMemberTrust(memberId, connection);
  if (!member) throw notFound('Member not found');

  const previousTier = member.trust_tier;
  const points = Math.max(0, Number(member.trust_points || 0) + delta);
  const tier = tierForPoints(points, settings);
  await trustModel.updateTrustPoints(connection, memberId, points, tier);

  await logAudit({
    connection,
    action: 'TRUST_ADJUSTED',
    entityType: 'member',
    entityId: memberId,
    details: { delta, outcome, loanId: loanId ?? null, notes: notes ?? null, previousTier, newTier: tier, points }
  });

  return { points, tier, limit: limitForTier(tier, settings), delta };
}

export function adjustMemberTrust({ memberId, pointsDelta, reason, userId = null, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM members WHERE id = ? FOR UPDATE', [memberId]);
    const member = await trustModel.findMemberTrust(memberId, connection);
    if (!member) throw notFound('Member not found');

    const settings = await getSettings(connection);
    const previousTier = member.trust_tier;
    const delta = Number(pointsDelta);
    const points = Math.max(0, Number(member.trust_points || 0) + delta);
    const tier = tierForPoints(points, settings);
    await trustModel.updateTrustPoints(connection, memberId, points, tier);

    await logAudit({
      connection,
      userId,
      action: 'TRUST_ADJUSTED',
      entityType: 'member',
      entityId: memberId,
      details: { delta, reason, previousTier, newTier: tier, points },
      ip
    });

    return {
      member_id: member.id,
      points,
      tier,
      previousTier,
      newTier: tier,
      limit: limitForTier(tier, settings)
    };
  });
}

export function recalculateTrust() {
  return withTransaction(async (connection) => {
    const settings = await getSettings(connection);
    const [members, loans] = await Promise.all([
      trustModel.activeMemberTrustRows(connection),
      trustModel.returnedLoansForTrust(connection)
    ]);

    const totals = new Map();
    for (const loan of loans) {
      const delta = deltaForOutcome(outcomeForLoan(loan), settings);
      totals.set(loan.member_id, (totals.get(loan.member_id) || 0) + delta);
    }

    let changed = 0;
    for (const member of members) {
      const previousPoints = Math.max(0, Number(member.trust_points || 0));
      const points = Math.max(0, totals.get(member.id) || 0);
      const tier = tierForPoints(points, settings);
      if (points === previousPoints && tier === member.trust_tier) continue;

      await trustModel.updateTrustPoints(connection, member.id, points, tier);
      await logAudit({
        connection,
        action: 'TRUST_ADJUSTED',
        entityType: 'member',
        entityId: member.id,
        details: {
          delta: points - previousPoints,
          reason: 'Recalculated from loan history',
          previousTier: member.trust_tier,
          newTier: tier,
          points
        }
      });
      changed += 1;
    }

    return { processed: members.length, changed };
  });
}

export async function getTrustOverview(memberId) {
  const member = await trustModel.findMemberTrust(memberId);
  if (!member) throw notFound('Member not found');

  const settings = await getSettings();
  const points = Math.max(0, Number(member.trust_points || 0));
  const tier = TIERS.includes(member.trust_tier) ? member.trust_tier : tierForPoints(points, settings);
  const nextIndex = TIERS.indexOf(tier) + 1;
  const nextTier = nextIndex < TIERS.length ? TIERS[nextIndex] : null;
  const nextThreshold = nextTier
    ? settingNumber(settings, `trust_threshold_${nextTier}`, DEFAULT_THRESHOLDS[nextTier])
    : null;
  const events = await trustModel.listTrustEvents(memberId, 10);

  return {
    member_id: member.id,
    points,
    tier,
    limit: limitForTier(tier, settings),
    next_tier: nextTier,
    points_to_next: nextTier ? Math.max(0, Math.ceil(nextThreshold - points)) : 0,
    recent_events: events.map((event) => ({
      id: event.id,
      action: event.action,
      details: parseDetails(event.details),
      created_at: event.created_at
    }))
  };
}
