import { withTransaction } from '../db/pool.js';
import { toDate } from '../utils/dates.js';
import { logAudit } from '../utils/audit.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { getSettings } from './settings.service.js';
import { notifyUsers } from './notification.service.js';
import * as fineModel from '../models/fine.model.js';
import * as memberModel from '../models/member.model.js';
import * as waiverModel from '../models/waiver.model.js';

function formatCredit(row) {
  return {
    ...row,
    id: Number(row.id),
    member_id: Number(row.member_id),
    amount: Number(row.amount || 0),
    related_id: row.related_id !== null && row.related_id !== undefined ? Number(row.related_id) : null,
    used_by_request_id: row.used_by_request_id !== null && row.used_by_request_id !== undefined
      ? Number(row.used_by_request_id)
      : null
  };
}

function formatRequest(row) {
  return {
    ...row,
    id: Number(row.id),
    member_id: Number(row.member_id),
    fine_id: row.fine_id !== null && row.fine_id !== undefined ? Number(row.fine_id) : null,
    credit_id: row.credit_id !== null && row.credit_id !== undefined ? Number(row.credit_id) : null,
    amount: Number(row.amount || 0),
    fine_amount: row.fine_amount !== null && row.fine_amount !== undefined ? Number(row.fine_amount) : null
  };
}

function positiveAmount(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw badRequest('amount must be greater than zero');
  }
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export async function getMemberOverview(memberId) {
  const [credits, requests, available] = await Promise.all([
    waiverModel.listCredits({ memberId }),
    waiverModel.listRequests({ memberId }),
    waiverModel.unusedTotal(memberId)
  ]);
  return {
    available_amount: Number(available || 0),
    credits: credits.map(formatCredit),
    requests: requests.map(formatRequest)
  };
}

export async function listRequestRows(filters = {}, pagination = { limit: 20, offset: 0 }, memberId = null) {
  const [rows, total] = await Promise.all([
    waiverModel.listRequests({ filters, pagination, memberId }),
    waiverModel.countRequests({ filters, memberId })
  ]);
  return { rows: rows.map(formatRequest), total };
}

export async function listCreditRows(filters = {}, pagination = { limit: 20, offset: 0 }, memberId = null) {
  const [rows, total] = await Promise.all([
    waiverModel.listCredits({ filters, pagination, memberId }),
    waiverModel.countCredits({ filters, memberId })
  ]);
  return { rows: rows.map(formatCredit), total };
}

export function grantManualCredit({ memberId, amount, reason = null, source = 'manual', userId, ip = null }) {
  const value = positiveAmount(amount);
  return withTransaction(async (connection) => {
    const member = await memberModel.findById(memberId, connection);
    if (!member) throw notFound('Member not found');

    const id = await waiverModel.insertCredit(connection, {
      memberId,
      source,
      amount: value,
      reason: reason || `Manual credit by user #${userId}`,
      createdBy: userId
    });
    await logAudit({
      connection,
      userId,
      action: 'WAIVER_CREDIT_GRANTED',
      entityType: 'member',
      entityId: memberId,
      details: { creditId: id, amount: value, reason },
      ip
    });
    await notifyUsers(connection, [member.user_id], {
      title: 'Fine waiver credit added',
      body: `You received a waiver credit of ${value.toFixed(2)}.`,
      type: 'waiver',
      relatedEntityType: 'member',
      relatedEntityId: Number(memberId)
    });
    return formatCredit(await waiverModel.findCredit(id, connection));
  });
}

export function createRequest({ memberId, amount, reason, fineId = null, creditId = null, userId, ip = null }) {
  const value = positiveAmount(amount);
  return withTransaction(async (connection) => {
    const member = await memberModel.findById(memberId, connection);
    if (!member) throw notFound('Member not found');

    if (fineId) {
      const fine = await waiverModel.findFine(fineId, connection);
      if (!fine || Number(fine.member_id) !== Number(memberId)) {
        throw badRequest('That fine does not belong to this member');
      }
      if (fine.status !== 'unpaid') throw conflict('Only unpaid fines can be waived');
    }

    if (creditId) {
      const credit = await waiverModel.findCredit(creditId, connection);
      if (!credit || Number(credit.member_id) !== Number(memberId)) {
        throw badRequest('That credit does not belong to this member');
      }
      if (credit.used_at) throw conflict('That credit has already been used');
      if (Number(credit.amount) < value) throw badRequest('Requested amount exceeds the selected credit');
    }

    const available = await waiverModel.unusedTotal(memberId, connection);
    if (value > available + 0.001) {
      throw badRequest(`You only have ${available.toFixed(2)} in available waiver credits`);
    }

    const id = await waiverModel.insertRequest(connection, {
      memberId,
      fineId,
      creditId,
      amount: value,
      reason
    });
    await logAudit({
      connection,
      userId,
      action: 'WAIVER_REQUEST_CREATED',
      entityType: 'waiver_request',
      entityId: id,
      details: { memberId, fineId, creditId, amount: value },
      ip
    });
    return formatRequest(await waiverModel.findRequest(id, connection));
  });
}

export async function decideRequest({ id, decision, decisionNotes = null, userId, ip = null }) {
  let notifyUserId = null;
  const request = await withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM fine_waiver_requests WHERE id = ? FOR UPDATE', [id]);
    const existing = await waiverModel.findRequest(id, connection);
    if (!existing) throw notFound('Waiver request not found');
    if (existing.status !== 'pending') throw conflict('This request has already been decided');

    notifyUserId = existing.user_id;
    let creditId = null;

    if (decision === 'approve') {
      if (existing.credit_id) {
        const selected = await waiverModel.findCredit(existing.credit_id, connection);
        if (!selected || Number(selected.member_id) !== Number(existing.member_id) || selected.used_at) {
          throw conflict('The selected credit is no longer available');
        }
        if (Number(selected.amount) < Number(existing.amount)) {
          throw badRequest('The selected credit cannot cover this request');
        }
        creditId = Number(existing.credit_id);
      } else {
        const candidates = await waiverModel.unusedCredits(existing.member_id, connection);
        const match = candidates.find((credit) => Number(credit.amount) >= Number(existing.amount));
        if (!match) throw conflict('No available credit can cover this request');
        creditId = Number(match.id);
      }

      const marked = await waiverModel.markCreditUsed(connection, creditId, id);
      if (!marked) throw conflict('The selected credit was already used');

      if (existing.fine_id) {
        const fine = await waiverModel.findFine(existing.fine_id, connection);
        if (!fine) throw notFound('Fine not found');
        await fineModel.waiveFine(
          connection,
          existing.fine_id,
          decisionNotes || `Waived via waiver request #${id}`
        );
      }
    }

    await waiverModel.updateRequest(connection, id, {
      status: decision === 'approve' ? 'approved' : 'rejected',
      decisionNotes,
      decidedBy: userId,
      creditId
    });
    await logAudit({
      connection,
      userId,
      action: decision === 'approve' ? 'WAIVER_REQUEST_APPROVED' : 'WAIVER_REQUEST_REJECTED',
      entityType: 'waiver_request',
      entityId: id,
      details: { decision, decisionNotes, creditId, fineId: existing.fine_id },
      ip
    });
    return formatRequest(await waiverModel.findRequest(id, connection));
  });

  if (notifyUserId) {
    await notifyUsers(null, [notifyUserId], {
      title: decision === 'approve' ? 'Waiver request approved' : 'Waiver request rejected',
      body: decision === 'approve'
        ? `Your fine waiver request for ${request.amount.toFixed(2)} was approved.`
        : `Your fine waiver request was rejected. ${request.decision_notes || ''}`.trim(),
      type: 'waiver',
      relatedEntityType: 'waiver_request',
      relatedEntityId: Number(id)
    });
  }

  return request;
}

/**
 * Integration helper for loan.service: grant a credit once per early return.
 * Returns the inserted credit summary, or null when ineligible/duplicate.
 */
export async function awardEarlyReturnCredit(connection, loan) {
  if (!loan?.id || !loan.member_id || !loan.returned_at || !loan.due_at) return null;

  const returnedAt = toDate(loan.returned_at);
  const dueAt = toDate(loan.due_at);
  if (returnedAt >= dueAt) return null;

  const existing = await waiverModel.findCreditBySourceAndRelated('early_return', loan.id, connection);
  if (existing) return null;

  const settings = await getSettings(connection);
  const amount = Number(settings.waiver_credit_early_amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const value = Math.round((amount + Number.EPSILON) * 100) / 100;

  const id = await waiverModel.insertCredit(connection, {
    memberId: loan.member_id,
    source: 'early_return',
    amount: value,
    reason: `Early return of loan #${loan.id}`,
    relatedId: loan.id,
    createdBy: null
  });

  return {
    id,
    member_id: Number(loan.member_id),
    source: 'early_return',
    amount: value,
    related_id: Number(loan.id),
    reason: `Early return of loan #${loan.id}`
  };
}
