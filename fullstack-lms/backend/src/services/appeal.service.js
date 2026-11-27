import { addDays, daysLate, toDate, toDbDateTime } from '../utils/dates.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { isStaffRole } from '../middleware/roles.js';

// Keep policy evaluation importable without a database driver. Every DB-related
// dependency is resolved only inside the request paths that actually need it.
const loadPool = () => import('../db/pool.js');
const loadModel = () => import('../models/appeal.model.js');
const loadReservationModel = () => import('../models/reservation.model.js');
const loadSettings = () => import('./settings.service.js');
const loadLoanService = () => import('./loan.service.js');

async function audit(entry) {
  const { logAudit } = await import('../utils/audit.js');
  return logAudit(entry);
}

const FIRST_TIME_FINE_APPEALS = 1;

function numberSetting(settings, key, fallback, { min = -Infinity, max = Infinity } = {}) {
  const value = Number(settings?.[key]);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

function blocked(outcome, reasons, extra = {}) {
  return { eligible: false, outcome, reasons, max_adjustment: 0, ...extra };
}

/**
 * Pure renewal policy evaluation.
 * Reservations, renewal limits and the overdue grace period are enforced
 * exactly the same way for member requests and for staff decisions.
 */
export function evaluateRenewalEligibility(loan, reservations = [], settings = {}, now = new Date()) {
  const reasons = [];
  if (!loan) return blocked('blocked_missing_loan', ['The loan could not be found']);

  const maxRenewals = numberSetting(settings, 'max_renewals', 2, { min: 0 });
  const renewalDays = numberSetting(settings, 'renewal_days', 7, { min: 0 });
  const overdueLimit = numberSetting(settings, 'renewal_overdue_limit_days', 0, { min: 0 });

  if (String(loan.status || '').toLowerCase() !== 'active' || loan.returned_at) {
    return blocked('blocked_inactive_loan', ['Only an active loan can be renewed']);
  }
  if (numberSetting(loan, 'renewals_count', 0, { min: 0 }) >= maxRenewals) {
    return blocked('blocked_max_renewals', [`This loan has reached the maximum of ${maxRenewals} renewals`], {
      max_renewals: maxRenewals
    });
  }
  const waiting = asArray(reservations).find((row) => {
    const status = String(row?.status || 'pending').toLowerCase();
    const sameBook = row?.book_id == null || loan.book_id == null || Number(row.book_id) === Number(loan.book_id);
    return ['pending', 'ready'].includes(status) && sameBook;
  });
  if (waiting) {
    return blocked('blocked_by_reservation', [
      'A member has reserved this book; the copy must be returned for the reservation queue'
    ]);
  }

  const current = toDate(now);
  const overdueDays = daysLate(loan.due_at, current);
  if (overdueDays > overdueLimit) {
    return blocked('blocked_overdue_limit', [
      `Renewals are only allowed up to ${overdueLimit} overdue day(s); this loan is ${overdueDays} day(s) late`
    ], { overdue_days: overdueDays, overdue_limit_days: overdueLimit });
  }

  const nextDue = addDays(loan.due_at, renewalDays);
  reasons.push('Loan is active');
  reasons.push(`Renewals used: ${Number(loan.renewals_count || 0)} of ${maxRenewals}`);
  reasons.push('No active reservation is waiting for this book');
  reasons.push(`Overdue days: ${overdueDays} (limit ${overdueLimit})`);
  return {
    eligible: true,
    outcome: 'eligible',
    reasons,
    next_due_at: toDbDateTime(nextDue),
    renewal_days: renewalDays,
    max_renewals: maxRenewals,
    overdue_days: overdueDays
  };
}

/**
 * Pure fine-dispute policy evaluation. Unlike a waiver credit request, an
 * appeal is a formal review: calculation errors and a first-time courtesy
 * review can permit a capped adjustment; repeat disputes can only be upheld.
 */
export function evaluateFineAppeal(fine, member, history = [], settings = {}) {
  if (!fine) return blocked('blocked_missing_fine', ['The fine could not be found']);

  const maxDisputes = numberSetting(settings, 'fine_appeal_max_per_member', 2, { min: 0 });
  const capPct = numberSetting(settings, 'fine_appeal_first_time_cap_pct', 50, { min: 0, max: 100 });
  const tolerance = numberSetting(settings, 'fine_appeal_calculation_tolerance', 0.01, { min: 0 });
  const amount = Number(fine.amount);

  if (!Number.isFinite(amount) || amount <= 0 || String(fine.status || '') !== 'unpaid') {
    return blocked('blocked_ineligible_fine', ['Only an unpaid fine can be disputed']);
  }
  if (member?.status && String(member.status) !== 'active') {
    return blocked('blocked_inactive_member', ['The member account is not active']);
  }

  const decided = asArray(history).filter((row) => ['approved', 'rejected'].includes(String(row?.status)));
  const firstTime = decided.length < FIRST_TIME_FINE_APPEALS;
  const duplicate = decided.some((row) => row?.fine_id != null && Number(row.fine_id) === Number(fine.id));
  if (duplicate) {
    return blocked('blocked_duplicate', ['This fine has already been disputed'], { first_time: firstTime });
  }
  if (decided.length >= maxDisputes) {
    return blocked('blocked_dispute_limit', [
      `Only ${maxDisputes} fine dispute(s) are allowed per member`
    ], { first_time: firstTime, max_disputes: maxDisputes });
  }

  const reasons = ['Fine is unpaid'];
  const rate = Number(fine.rate_per_day);
  const days = Number(fine.days_late);
  const expected = String(fine.reason || '') === 'late'
    && Number.isFinite(rate) && rate >= 0
    && Number.isFinite(days) && days >= 0
    ? roundMoney(rate * days)
    : null;
  const calculationError = expected !== null && amount > expected + tolerance + 0.001;

  if (calculationError) {
    reasons.push(`Late-fine calculation expected ${expected.toFixed(2)} but the fine is ${amount.toFixed(2)}`);
    return {
      eligible: true,
      outcome: 'eligible_calculation_error',
      reasons,
      first_time: firstTime,
      expected_amount: expected,
      max_adjustment: roundMoney(amount - expected),
      max_disputes: maxDisputes
    };
  }
  if (firstTime) {
    reasons.push('First dispute: a capped courtesy adjustment may be considered');
    return {
      eligible: true,
      outcome: 'eligible_first_time',
      reasons,
      first_time: true,
      expected_amount: expected,
      max_adjustment: roundMoney((amount * capPct) / 100),
      max_disputes: maxDisputes
    };
  }
  reasons.push('Repeat dispute: the fine may only be upheld or the appeal rejected');
  return {
    eligible: true,
    outcome: 'eligible_repeat',
    reasons,
    first_time: false,
    expected_amount: expected,
    max_adjustment: 0,
    max_disputes: maxDisputes
  };
}

export function assertStaffDecisionRole(actorRole) {
  if (!isStaffRole(actorRole)) throw forbidden('Only library staff can decide appeals');
}

export async function getPolicy() {
  const { getSettings } = await loadSettings();
  const settings = await getSettings();
  return {
    max_renewals: numberSetting(settings, 'max_renewals', 2, { min: 0 }),
    renewal_days: numberSetting(settings, 'renewal_days', 7, { min: 0 }),
    renewal_overdue_limit_days: numberSetting(settings, 'renewal_overdue_limit_days', 0, { min: 0 }),
    fine_appeal_max_per_member: numberSetting(settings, 'fine_appeal_max_per_member', 2, { min: 0 }),
    fine_appeal_first_time_cap_pct: numberSetting(settings, 'fine_appeal_first_time_cap_pct', 50, { min: 0, max: 100 }),
    fine_appeal_calculation_tolerance: numberSetting(settings, 'fine_appeal_calculation_tolerance', 0.01, { min: 0 })
  };
}

function memberScope(user) {
  if (isStaffRole(user?.role)) return null;
  if (!user?.member_id) throw badRequest('Member profile required');
  return user.member_id;
}

function filtersFor(query = {}) {
  return { status: query.status, q: query.q, from: query.from, to: query.to };
}

function policyJson(evaluation) {
  return JSON.stringify({
    outcome: evaluation.outcome,
    eligible: evaluation.eligible,
    reasons: evaluation.reasons,
    max_adjustment: evaluation.max_adjustment ?? 0,
    next_due_at: evaluation.next_due_at || null,
    evaluated_at: new Date().toISOString()
  });
}

function policyConflict(message, evaluation) {
  const error = conflict(message);
  error.details = evaluation;
  return error;
}

export async function listRenewalRows(filters = {}, pagination = { limit: 20, offset: 0 }, user = {}) {
  const memberId = memberScope(user);
  const model = await loadModel();
  const [rows, total] = await Promise.all([
    model.listRenewalRequests(filtersFor(filters), pagination, memberId),
    model.countRenewalRequests(filtersFor(filters), memberId)
  ]);
  return { rows, total };
}

export async function listFineAppealRows(filters = {}, pagination = { limit: 20, offset: 0 }, user = {}) {
  const memberId = memberScope(user);
  const model = await loadModel();
  const [rows, total] = await Promise.all([
    model.listFineAppeals(filtersFor(filters), pagination, memberId),
    model.countFineAppeals(filtersFor(filters), memberId)
  ]);
  return { rows, total };
}

export async function createRenewalRequest({ loanId, reason = null, user, ip = null }) {
  const memberId = memberScope(user);
  const { withTransaction } = await loadPool();
  const model = await loadModel();
  const reservationModel = await loadReservationModel();
  const { getSettings } = await loadSettings();

  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM loans WHERE id = ? FOR UPDATE', [loanId]);
    const loan = await model.findLoan(loanId, connection);
    if (!loan) throw notFound('Loan not found');
    if (Number(loan.member_id) !== Number(memberId)) throw forbidden('This loan does not belong to you');
    if (loan.member_status && String(loan.member_status) !== 'active') {
      throw badRequest('An active membership is required to request a renewal');
    }

    const [pending] = await connection.execute(
      `SELECT id FROM renewal_requests WHERE loan_id = ? AND status = 'pending' LIMIT 1`,
      [loanId]
    );
    if (pending.length) throw conflict('A renewal request for this loan is already pending');

    const reservations = await reservationModel.pendingForBook(loan.book_id, connection);
    const settings = await getSettings(connection);
    const evaluation = evaluateRenewalEligibility(loan, reservations, settings, new Date());
    if (!evaluation.eligible) {
      throw policyConflict(`Renewal is not available: ${evaluation.reasons.join(' ')}`, evaluation);
    }

    const id = await model.insertRenewalRequest(connection, {
      memberId,
      loanId,
      reason,
      policyOutcome: evaluation.outcome,
      policyDetails: policyJson(evaluation)
    });
    await audit({
      connection,
      userId: user.id,
      action: 'RENEWAL_APPEAL_SUBMITTED',
      entityType: 'renewal_request',
      entityId: id,
      details: { loanId, memberId, policyOutcome: evaluation.outcome, nextDueAt: evaluation.next_due_at },
      ip
    });
    return model.findRenewalRequest(id, connection);
  });
}

export async function createFineAppeal({ fineId, reason, user, ip = null }) {
  const memberId = memberScope(user);
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 10) throw badRequest('Explain the dispute in at least 10 characters');

  const { withTransaction } = await loadPool();
  const model = await loadModel();
  const { getSettings } = await loadSettings();

  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM fines WHERE id = ? FOR UPDATE', [fineId]);
    const fine = await model.findFine(fineId, connection);
    if (!fine) throw notFound('Fine not found');
    if (Number(fine.member_id) !== Number(memberId)) throw forbidden('This fine does not belong to you');

    const [pending] = await connection.execute(
      `SELECT id FROM fine_appeals WHERE fine_id = ? AND status = 'pending' LIMIT 1`,
      [fineId]
    );
    if (pending.length) throw conflict('This fine already has a pending appeal');

    const history = await model.historyForMember(memberId, connection);
    const settings = await getSettings(connection);
    const evaluation = evaluateFineAppeal(
      fine,
      { id: memberId, status: fine.member_status },
      history,
      settings
    );
    if (!evaluation.eligible) {
      throw policyConflict(`Fine appeal is not available: ${evaluation.reasons.join(' ')}`, evaluation);
    }

    const id = await model.insertFineAppeal(connection, {
      memberId,
      fineId,
      reason: cleanReason,
      policyOutcome: evaluation.outcome,
      policyDetails: policyJson(evaluation)
    });
    await audit({
      connection,
      userId: user.id,
      action: 'FINE_APPEAL_SUBMITTED',
      entityType: 'fine_appeal',
      entityId: id,
      details: { fineId, memberId, policyOutcome: evaluation.outcome },
      ip
    });
    return model.findFineAppeal(id, connection);
  });
}

export async function decideRenewalRequest({
  id,
  decision,
  decisionNotes,
  actorRole,
  userId,
  ip = null
}) {
  assertStaffDecisionRole(actorRole);
  if (!['approve', 'reject'].includes(decision)) throw badRequest('decision must be approve or reject');
  const notes = String(decisionNotes || '').trim();
  if (notes.length < 10) throw badRequest('A decision explanation of at least 10 characters is required');

  const { withTransaction } = await loadPool();
  const model = await loadModel();
  const reservationModel = await loadReservationModel();
  const { getSettings } = await loadSettings();
  const { renewLoan } = await loadLoanService();

  const decided = await withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM renewal_requests WHERE id = ? FOR UPDATE', [id]);
    const request = await model.findRenewalRequest(id, connection);
    if (!request) throw notFound('Renewal request not found');
    if (request.status !== 'pending') throw conflict('This renewal request has already been decided');

    const loan = await model.findLoan(request.loan_id, connection);
    const reservations = loan ? await reservationModel.pendingForBook(loan.book_id, connection) : [];
    const settings = await getSettings(connection);
    const evaluation = evaluateRenewalEligibility(loan, reservations, settings, new Date());
    if (decision === 'approve' && !evaluation.eligible) {
      throw policyConflict(`Policy does not allow this renewal: ${evaluation.reasons.join(' ')}`, evaluation);
    }

    await model.updateRenewalRequest(connection, id, {
      status: decision === 'approve' ? 'approved' : 'rejected',
      decisionNotes: notes,
      decidedBy: userId
    });
    await audit({
      connection,
      userId,
      action: decision === 'approve' ? 'RENEWAL_APPEAL_APPROVED' : 'RENEWAL_APPEAL_REJECTED',
      entityType: 'renewal_request',
      entityId: Number(id),
      details: {
        decision,
        decisionNotes: notes,
        loanId: request.loan_id,
        policyOutcome: evaluation.outcome,
        policyReasons: evaluation.reasons
      },
      ip
    });
    return {
      request: await model.findRenewalRequest(id, connection),
      loanId: request.loan_id,
      shouldExecute: decision === 'approve'
    };
  });

  if (!decided.shouldExecute) {
    return { request: await model.findRenewalRequest(id), execution: { status: 'not_applicable' } };
  }

  // Execute the real renewal after the decision commits. renewLoan owns its
  // own transaction, so it must not be nested inside the transaction above.
  try {
    const loan = await renewLoan({
      loanId: decided.loanId,
      notes: `Approved renewal appeal #${id}: ${notes}`,
      userId,
      ip
    });
    await withTransaction(async (connection) => {
      await model.updateRenewalRequest(connection, id, {
        executedAt: toDbDateTime(new Date()),
        executionNotes: 'Loan renewal applied by renewLoan'
      });
      await audit({
        connection,
        userId,
        action: 'RENEWAL_APPEAL_EXECUTED',
        entityType: 'renewal_request',
        entityId: Number(id),
        details: { loanId: decided.loanId, dueAt: loan.due_at },
        ip
      });
    });
    return {
      request: await model.findRenewalRequest(id),
      loan,
      execution: { status: 'applied' }
    };
  } catch (error) {
    await withTransaction(async (connection) => {
      await model.updateRenewalRequest(connection, id, {
        executionNotes: `Execution pending: ${error.message}`.slice(0, 500)
      });
      await audit({
        connection,
        userId,
        action: 'RENEWAL_APPEAL_EXECUTION_PENDING',
        entityType: 'renewal_request',
        entityId: Number(id),
        details: { loanId: decided.loanId, reason: error.message },
        ip
      });
    });
    return {
      request: await model.findRenewalRequest(id),
      loan: null,
      execution: { status: 'pending', reason: error.message }
    };
  }
}

export async function decideFineAppeal({
  id,
  decision,
  decisionNotes,
  relief = 'uphold',
  adjustedAmount = null,
  actorRole,
  userId,
  ip = null
}) {
  assertStaffDecisionRole(actorRole);
  if (!['approve', 'reject'].includes(decision)) throw badRequest('decision must be approve or reject');
  const notes = String(decisionNotes || '').trim();
  if (notes.length < 10) throw badRequest('A decision explanation of at least 10 characters is required');
  const requestedRelief = decision === 'reject' ? 'uphold' : String(relief || 'uphold');
  if (!['uphold', 'reduce', 'dismiss'].includes(requestedRelief)) {
    throw badRequest('relief must be uphold, reduce or dismiss');
  }

  const { withTransaction } = await loadPool();
  const model = await loadModel();
  const { getSettings } = await loadSettings();

  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM fine_appeals WHERE id = ? FOR UPDATE', [id]);
    const appeal = await model.findFineAppeal(id, connection);
    if (!appeal) throw notFound('Fine appeal not found');
    if (appeal.status !== 'pending') throw conflict('This fine appeal has already been decided');

    const fine = await model.findFine(appeal.fine_id, connection);
    if (!fine || Number(fine.member_id) !== Number(appeal.member_id)) {
      throw notFound('Fine not found');
    }
    const history = await model.historyForMember(appeal.member_id, connection);
    const settings = await getSettings(connection);
    const evaluation = evaluateFineAppeal(
      fine,
      { id: appeal.member_id, status: fine.member_status },
      history,
      settings
    );

    const amountBefore = Number(fine.amount);
    let amountAfter = null;
    if (decision === 'approve') {
      if (!evaluation.eligible) {
        throw policyConflict(`Policy does not allow this appeal: ${evaluation.reasons.join(' ')}`, evaluation);
      }
      if (requestedRelief === 'uphold') {
        amountAfter = amountBefore;
      } else {
        if (evaluation.max_adjustment <= 0) {
          throw policyConflict('Policy does not permit a fine adjustment for this dispute', evaluation);
        }
        if (requestedRelief === 'dismiss') {
          amountAfter = 0;
        } else {
          amountAfter = Number(adjustedAmount);
          if (!Number.isFinite(amountAfter) || amountAfter >= amountBefore) {
            throw badRequest('adjusted_amount must be less than the current fine amount');
          }
        }
        const minimum = roundMoney(amountBefore - evaluation.max_adjustment);
        if (amountAfter < minimum - 0.001) {
          throw policyConflict(
            `Policy allows reducing this fine to no less than ${minimum.toFixed(2)}`,
            evaluation
          );
        }
        const applied = await model.applyFineAdjustment(
          connection,
          fine.id,
          roundMoney(amountAfter),
          `Appeal #${id} ${requestedRelief}: ${notes}`.slice(0, 500)
        );
        if (!applied) throw conflict('The fine is no longer unpaid; its amount was not changed');
        amountAfter = roundMoney(amountAfter);
      }
    }

    await model.updateFineAppeal(connection, id, {
      status: decision === 'approve' ? 'approved' : 'rejected',
      decisionNotes: notes,
      relief: requestedRelief,
      adjustedAmount: amountAfter,
      decidedBy: userId
    });
    await audit({
      connection,
      userId,
      action: decision === 'approve' ? 'FINE_APPEAL_APPROVED' : 'FINE_APPEAL_REJECTED',
      entityType: 'fine_appeal',
      entityId: Number(id),
      details: {
        decision,
        decisionNotes: notes,
        relief: requestedRelief,
        fineId: fine.id,
        amountBefore,
        amountAfter,
        policyOutcome: evaluation.outcome,
        policyReasons: evaluation.reasons,
        maxAdjustment: evaluation.max_adjustment
      },
      ip
    });
    return model.findFineAppeal(id, connection);
  });
}
