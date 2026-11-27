import { pool, withTransaction } from '../db/pool.js';
import { logAudit } from '../utils/audit.js';
import { toDbDateTime } from '../utils/dates.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';
import { isStaffRole } from '../middleware/roles.js';
import { resolvePayload } from './qr.service.js';
import { issueLoan, returnLoan } from './loan.service.js';
import * as kioskModel from '../models/kiosk.model.js';

const BLOCKED_COPY_STATUSES = new Set(['lost', 'damaged']);
const BLOCKED_MEMBER_STATUSES = new Set(['blocked', 'suspended', 'banned']);

function parseMoment(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (value === null || value === undefined || value === '') return null;
  const text = String(value);
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? `${text}T23:59:59Z`
    : /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)
      ? `${text.replace(' ', 'T')}Z`
      : text;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function emptyCheck() {
  return { ok: false, code: null, reason: null };
}

/**
 * Pure, database-free eligibility decision for a kiosk transaction.
 *
 * Callers must pass authoritative member/copy rows; no client-supplied
 * eligibility flag is ever read here.
 */
export function evaluateKioskEligibility(member, copy, options = {}) {
  const now = parseMoment(options.now) || new Date();
  const action = options.action === 'return' ? 'return' : 'issue';
  const checks = { member: emptyCheck(), copy: emptyCheck() };

  const fail = (check, code, reason) => {
    check.ok = false;
    check.code = code;
    check.reason = reason;
  };

  if (!member || typeof member !== 'object') {
    fail(checks.member, 'MEMBER_NOT_FOUND', 'Member record was not found');
  } else if (member.blocked === true || member.is_blocked === true ||
    BLOCKED_MEMBER_STATUSES.has(String(member.status || '').toLowerCase())) {
    fail(checks.member, 'MEMBER_BLOCKED', 'Member is blocked from using the kiosk');
  } else if (member.status && String(member.status).toLowerCase() !== 'active') {
    fail(checks.member, 'MEMBER_INACTIVE', 'Member account is not active');
  } else if (member.user_status && String(member.user_status).toLowerCase() !== 'active') {
    fail(checks.member, 'MEMBER_INACTIVE', 'Member account is not active');
  } else {
    const expiry = parseMoment(member.membership_expires_at);
    if (expiry && expiry.getTime() < now.getTime()) {
      fail(checks.member, 'MEMBERSHIP_EXPIRED', 'Membership has expired');
    } else if (
      Number.isFinite(options.activeLoans) && Number.isFinite(options.maxLoans) &&
      Number(options.maxLoans) > 0 && Number(options.activeLoans) >= Number(options.maxLoans)
    ) {
      fail(checks.member, 'LOAN_LIMIT_REACHED', 'Member has reached the active loan limit');
    } else {
      checks.member.ok = true;
    }
  }

  if (!copy || typeof copy !== 'object') {
    fail(checks.copy, 'COPY_NOT_FOUND', 'Book copy was not found');
  } else {
    const copyStatus = String(copy.status || '').toLowerCase();
    if (copy.blocked === true || copy.is_blocked === true || BLOCKED_COPY_STATUSES.has(copyStatus)) {
      fail(checks.copy, 'COPY_BLOCKED', `Copy status "${copyStatus || 'unknown'}" cannot be handled at the kiosk`);
    } else if (copy.book_is_active === false) {
      fail(checks.copy, 'BOOK_RETIRED', 'This book is retired and cannot be handled at the kiosk');
    } else if (action === 'issue' && copyStatus !== 'available') {
      fail(checks.copy, 'COPY_UNAVAILABLE', `Copy is ${copyStatus || 'unavailable'} and cannot be issued`);
    } else {
      checks.copy.ok = true;
    }
  }

  const failure = !checks.member.ok ? checks.member : !checks.copy.ok ? checks.copy : null;
  return {
    eligible: !failure,
    code: failure?.code || null,
    reason: failure?.reason || null,
    action,
    evaluatedAt: now.toISOString(),
    checks
  };
}

async function resolveIdentity(payload, expectedType, fieldName) {
  let identity;
  try {
    identity = await resolvePayload(payload);
  } catch (error) {
    throw badRequest(`Could not resolve ${fieldName}: ${error.message}`);
  }
  if (identity.type !== expectedType) {
    throw badRequest(`${fieldName} must identify a ${expectedType}`);
  }
  return identity;
}

function tagFailure(error, code) {
  if (code && !error.kioskCode) error.kioskCode = code;
  return error;
}

async function assertUsableSession(sessionId, user) {
  if (!sessionId) throw badRequest('An active kiosk session is required');
  const session = await kioskModel.findSession(sessionId);
  if (!session) throw notFound('Kiosk session not found');
  if (session.status !== 'open') throw conflict('Kiosk session is already closed');
  if (!session.terminal_status || session.terminal_status !== 'active') {
    throw conflict('Kiosk terminal is not available');
  }
  if (!isStaffRole(user.role) && Number(session.operator_user_id) !== Number(user.id)) {
    throw forbidden('This kiosk session belongs to another user');
  }
  return session;
}

async function resolveMemberId({ memberPayload, memberId }, user) {
  let resolved = null;
  if (memberPayload) {
    resolved = (await resolveIdentity(memberPayload, 'member', 'member_payload')).id;
  } else if (memberId) {
    resolved = Number(memberId);
  } else if (!isStaffRole(user.role) && user.member_id) {
    resolved = Number(user.member_id);
  } else {
    throw badRequest('A member payload or member_id is required');
  }
  if (!isStaffRole(user.role) && user.member_id && Number(resolved) !== Number(user.member_id)) {
    throw forbidden('You can only use the kiosk for your own membership');
  }
  return resolved;
}

async function resolveCopyId({ bookPayload, copyId }) {
  if (bookPayload) return (await resolveIdentity(bookPayload, 'book', 'book_payload')).copy.id;
  if (copyId) return Number(copyId);
  throw badRequest('A book payload or copy_id is required');
}

async function recordOutcome(context) {
  try {
    const transactionId = await kioskModel.insertTransaction(pool, {
      terminal_id: context.terminalId,
      session_id: context.sessionId,
      transaction_type: context.type,
      member_id: context.memberId,
      copy_id: context.copyId,
      loan_id: context.loanId,
      performed_by_user_id: context.userId,
      status: context.status,
      reason: context.reason || null,
      payload: context.payload || null
    });
    if (context.status === 'success') {
      await logAudit({
        userId: context.userId,
        action: context.type === 'issue' ? 'KIOSK_ISSUE' : 'KIOSK_RETURN',
        entityType: 'kiosk_transaction',
        entityId: transactionId,
        details: {
          terminalId: context.terminalId,
          sessionId: context.sessionId,
          memberId: context.memberId,
          copyId: context.copyId,
          loanId: context.loanId || null
        },
        ip: context.ip
      });
    } else {
      await kioskModel.insertError(pool, {
        transaction_id: transactionId,
        terminal_id: context.terminalId,
        session_id: context.sessionId,
        user_id: context.userId,
        error_code: context.errorCode || 'KIOSK_ERROR',
        message: context.reason || 'Kiosk transaction failed',
        payload: context.payload || null
      });
    }
    return transactionId;
  } catch (error) {
    // Recording is observational: never mask the original transaction result.
    console.error(`Unable to record kiosk ${context.status}: ${error.message}`);
    return null;
  }
}

export async function listTerminals({ user } = {}) {
  const terminals = await kioskModel.listTerminals();
  return isStaffRole(user?.role)
    ? terminals
    : terminals.filter((terminal) => terminal.status === 'active');
}

export async function createSession({ terminalId, terminalCode, notes, user, ip }) {
  const terminal = terminalId
    ? await kioskModel.findTerminal(terminalId)
    : terminalCode
      ? await kioskModel.findTerminalByCode(String(terminalCode).trim().toUpperCase())
      : null;
  if (!terminal) throw notFound('Kiosk terminal not found');
  if (terminal.status !== 'active') throw conflict('Kiosk terminal is not available');

  const sessionId = await withTransaction(async (connection) => {
    const id = await kioskModel.insertSession(connection, {
      terminalId: terminal.id,
      operatorId: user.id,
      notes
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'KIOSK_SESSION_STARTED',
      entityType: 'kiosk_session',
      entityId: id,
      details: { terminalId: terminal.id, terminalCode: terminal.terminal_code },
      ip
    });
    return id;
  });
  return kioskModel.findSession(sessionId);
}

export async function closeSession({ sessionId, user, ip }) {
  const session = await assertUsableSession(sessionId, user);
  const endedAt = toDbDateTime(new Date());
  await withTransaction(async (connection) => {
    await kioskModel.closeSession(connection, sessionId, endedAt);
    await logAudit({
      connection,
      userId: user.id,
      action: 'KIOSK_SESSION_CLOSED',
      entityType: 'kiosk_session',
      entityId: sessionId,
      details: { terminalId: session.terminal_id },
      ip
    });
  });
  return kioskModel.findSession(sessionId);
}

export async function issueWithKiosk({
  sessionId, memberPayload, bookPayload, memberId, copyId, rfidTag = null,
  notes = null, dueAt = null, user, ip = null
}) {
  const session = await assertUsableSession(sessionId, user);
  const record = {
    terminalId: session.terminal_id,
    sessionId: session.id,
    type: 'issue',
    userId: user.id,
    ip,
    payload: {
      member_payload: memberPayload || null,
      book_payload: bookPayload || null,
      rfid_tag: rfidTag || null,
      member_id: memberId || null,
      copy_id: copyId || null,
      notes: notes || null
    }
  };

  try {
    record.memberId = await resolveMemberId({ memberPayload, memberId }, user);
    record.copyId = await resolveCopyId({ bookPayload, copyId });

    const [member, copy] = await Promise.all([
      kioskModel.findMemberEligibility(record.memberId),
      kioskModel.findCopyEligibility(record.copyId)
    ]);
    const decision = evaluateKioskEligibility(member, copy, { action: 'issue' });
    if (!decision.eligible) throw tagFailure(conflict(decision.reason), decision.code);

    const loan = await issueLoan({
      memberId: record.memberId,
      bookId: copy.book_id,
      copyId: record.copyId,
      dueAt: dueAt || null,
      notes,
      issuedBy: user.id,
      ip
    });
    record.loanId = loan?.id || null;
    await recordOutcome({ ...record, status: 'success' });
    return {
      loan,
      terminal_id: session.terminal_id,
      session_id: session.id,
      eligibility: { eligible: true, code: null }
    };
  } catch (error) {
    await recordOutcome({
      ...record,
      status: 'failure',
      reason: error.message,
      errorCode: error.kioskCode || error.code || 'KIOSK_ISSUE_FAILED'
    });
    throw error;
  }
}

export async function returnWithKiosk({
  sessionId, memberPayload, bookPayload, memberId, copyId, rfidTag = null,
  condition = 'good', notes = null, user, ip = null
}) {
  const session = await assertUsableSession(sessionId, user);
  const record = {
    terminalId: session.terminal_id,
    sessionId: session.id,
    type: 'return',
    userId: user.id,
    ip,
    payload: {
      member_payload: memberPayload || null,
      book_payload: bookPayload || null,
      rfid_tag: rfidTag || null,
      member_id: memberId || null,
      copy_id: copyId || null,
      condition,
      notes: notes || null
    }
  };

  try {
    let requestedMemberId = null;
    if (memberPayload) {
      requestedMemberId = (await resolveIdentity(memberPayload, 'member', 'member_payload')).id;
    } else if (memberId) {
      requestedMemberId = Number(memberId);
    } else if (!isStaffRole(user.role) && user.member_id) {
      requestedMemberId = Number(user.member_id);
    }
    if (!isStaffRole(user.role) && user.member_id &&
      requestedMemberId && Number(requestedMemberId) !== Number(user.member_id)) {
      throw forbidden('You can only return your own books at the kiosk');
    }

    record.copyId = await resolveCopyId({ bookPayload, copyId });
    const loan = await kioskModel.findActiveLoanForCopy(record.copyId);
    if (!loan) throw notFound('No active loan found for this copy');
    if (requestedMemberId && Number(requestedMemberId) !== Number(loan.member_id)) {
      throw forbidden('This copy is not on loan to the supplied member');
    }
    record.memberId = Number(loan.member_id);
    record.loanId = loan.id;

    const [member, copy] = await Promise.all([
      kioskModel.findMemberEligibility(loan.member_id),
      kioskModel.findCopyEligibility(record.copyId)
    ]);
    const decision = evaluateKioskEligibility(member, copy, { action: 'return' });
    if (!decision.eligible) throw tagFailure(conflict(decision.reason), decision.code);

    const result = await returnLoan({
      loanId: loan.id,
      condition,
      notes,
      userId: user.id,
      ip
    });
    await recordOutcome({ ...record, status: 'success' });
    return {
      result,
      terminal_id: session.terminal_id,
      session_id: session.id,
      eligibility: { eligible: true, code: null }
    };
  } catch (error) {
    await recordOutcome({
      ...record,
      status: 'failure',
      reason: error.message,
      errorCode: error.kioskCode || error.code || 'KIOSK_RETURN_FAILED'
    });
    throw error;
  }
}

export async function listTransactions({ filters = {}, pagination = {}, user }) {
  const scoped = isStaffRole(user.role)
    ? filters
    : { ...filters, owner_user_id: user.id, member_id: user.member_id || undefined };
  const [rows, total] = await Promise.all([
    kioskModel.listTransactions(scoped, pagination),
    kioskModel.countTransactions(scoped)
  ]);
  return { rows, total };
}

export async function listErrors({ filters = {}, pagination = {}, user }) {
  const scoped = isStaffRole(user.role)
    ? filters
    : { ...filters, owner_user_id: user.id };
  const [rows, total] = await Promise.all([
    kioskModel.listErrors(scoped, pagination),
    kioskModel.countErrors(scoped)
  ]);
  return { rows, total };
}
