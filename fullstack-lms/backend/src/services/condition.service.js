import { withTransaction } from '../db/pool.js';
import { logAudit } from '../utils/audit.js';
import { badRequest, notFound } from '../utils/errors.js';
import * as conditionModel from '../models/condition.model.js';

const STAGES = new Set(['issue', 'return', 'inspection']);
const GRADES = new Set(['new', 'good', 'worn', 'damaged']);

export async function listConditions(filters = {}, pagination = { limit: 20, offset: 0 }) {
  const [rows, total] = await Promise.all([
    conditionModel.listCopies(filters, pagination),
    conditionModel.countCopies(filters)
  ]);
  return { rows, total };
}

export async function getCopyDetail(copyId) {
  const copy = await conditionModel.findCopy(copyId);
  if (!copy) throw notFound('Copy not found');
  return { copy, history: await conditionModel.listHistory(copyId) };
}

/**
 * Shared integration helper: writes the condition log and refreshes the copy.
 * Deliberately does not audit — callers (e.g. loan.service) audit the whole
 * circulation action themselves.
 */
export async function recordCondition(connection, {
  copyId,
  loanId = null,
  memberId = null,
  stage,
  grade,
  notes = null,
  userId
}) {
  if (!STAGES.has(stage)) throw badRequest('Invalid condition stage');
  if (!GRADES.has(grade)) throw badRequest('Invalid condition grade');

  const copy = await conditionModel.findCopy(copyId, connection);
  if (!copy) throw notFound('Copy not found');

  let loan = null;
  if (loanId) {
    const [rows] = await connection.execute(
      'SELECT id, member_id, copy_id FROM loans WHERE id = ? LIMIT 1',
      [loanId]
    );
    loan = rows[0] || null;
    if (!loan) throw notFound('Loan not found');
  }

  const conditionId = await conditionModel.insertCondition(connection, {
    loanId,
    copyId,
    memberId: memberId || loan?.member_id || null,
    stage,
    grade,
    notes,
    userId
  });

  await conditionModel.updateCopyCondition(connection, copyId, {
    grade,
    notes,
    needsRepair: grade === 'damaged' ? true : undefined
  });
  if (loanId) {
    await conditionModel.updateLoanCondition(connection, loanId, { stage, grade });
  }

  return conditionModel.findCondition(conditionId, connection);
}

export function logCondition({ copyId, loanId = null, memberId = null, stage, grade, notes = null, userId, ip = null }) {
  return withTransaction(async (connection) => {
    const entry = await recordCondition(connection, { copyId, loanId, memberId, stage, grade, notes, userId });
    await logAudit({
      connection,
      userId,
      action: 'BOOK_CONDITION_LOGGED',
      entityType: 'book_copy',
      entityId: copyId,
      details: { conditionId: entry.id, loanId, stage, grade },
      ip
    });
    return { entry, copy: await conditionModel.findCopy(copyId, connection) };
  });
}

export function updateFlags({ copyId, needsRepair, needsReplacement, grade = undefined, notes = undefined, userId, ip = null }) {
  return withTransaction(async (connection) => {
    if (!await conditionModel.findCopy(copyId, connection)) throw notFound('Copy not found');
    await conditionModel.setFlags(connection, copyId, { needsRepair, needsReplacement, grade, notes });
    await logAudit({
      connection,
      userId,
      action: 'BOOK_CONDITION_FLAGS_UPDATED',
      entityType: 'book_copy',
      entityId: copyId,
      details: { needsRepair, needsReplacement, grade },
      ip
    });
    return { copy: await conditionModel.findCopy(copyId, connection) };
  });
}

export function markRepaired({ copyId, notes = null, userId, ip = null }) {
  return withTransaction(async (connection) => {
    if (!await conditionModel.findCopy(copyId, connection)) throw notFound('Copy not found');
    await conditionModel.clearRepair(connection, copyId, notes);
    await logAudit({
      connection,
      userId,
      action: 'BOOK_CONDITION_REPAIRED',
      entityType: 'book_copy',
      entityId: copyId,
      details: { notes },
      ip
    });
    return { copy: await conditionModel.findCopy(copyId, connection) };
  });
}
