import { withTransaction } from '../db/pool.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { logAudit } from '../utils/audit.js';
import { addDays, addHours, daysLate, roundingMoney, toDbDate, toDbDateTime, toDate } from '../utils/dates.js';
import { getSettings } from './settings.service.js';
import * as equipmentModel from '../models/equipment.model.js';
import {
  CLOSED_LOAN_STATUSES,
  equipmentDueState,
  withDueStates
} from './equipment.rules.js';

export { equipmentDueState, withDueStates } from './equipment.rules.js';

const number = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

function parseDate(value) {
  if (value instanceof Date) return value;
  const text = String(value ?? '');
  const mysqlDateTime = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(text);
  return new Date(mysqlDateTime ? `${text.replace(' ', 'T')}Z` : text);
}

export async function createCategory({ body = {}, user, ip = null }) {
  return withTransaction(async (connection) => {
    const id = await equipmentModel.createCategory(connection, body);
    await logAudit({
      connection,
      userId: user.id,
      action: 'EQUIPMENT_CATEGORY_CREATED',
      entityType: 'equipment_category',
      entityId: id,
      details: { name: body.name },
      ip
    });
    return equipmentModel.findCategoryById(id, connection);
  });
}

export async function createAsset({ body = {}, user, ip = null }) {
  return withTransaction(async (connection) => {
    const category = await equipmentModel.findCategoryById(body.category_id, connection);
    if (!category) throw notFound('Equipment category not found');
    const id = await equipmentModel.createAsset(connection, {
      assetTag: body.asset_tag,
      categoryId: body.category_id,
      name: body.name,
      model: body.model,
      serialNumber: body.serial_number,
      conditionGrade: body.condition_grade,
      status: body.status || 'available',
      location: body.location,
      notes: body.notes,
      acquiredAt: body.acquired_at ? toDbDate(body.acquired_at) : null,
      createdByUserId: user.id
    });
    await logAudit({
      connection,
      userId: user.id,
      action: 'EQUIPMENT_ASSET_CREATED',
      entityType: 'equipment_asset',
      entityId: id,
      details: { asset_tag: body.asset_tag, category_id: body.category_id },
      ip
    });
    return equipmentModel.findAssetById(id, connection);
  });
}

export async function issueAsset({ id, body = {}, user, ip = null }) {
  return withTransaction(async (connection) => {
    const asset = await equipmentModel.findAssetById(id, connection, true);
    if (!asset) throw notFound('Equipment asset not found');
    if (asset.status !== 'available') throw conflict('This asset is not available to issue');

    let borrowerUserId = body.user_id || null;
    let memberId = body.member_id || null;
    if (!borrowerUserId && memberId) {
      const [members] = await connection.execute('SELECT user_id FROM members WHERE id = ? LIMIT 1', [memberId]);
      if (!members.length) throw notFound('Member not found');
      borrowerUserId = members[0].user_id;
    }
    if (!borrowerUserId) throw badRequest('Select a borrower (user_id or member_id)');
    const [borrowers] = await connection.execute(
      'SELECT id, status FROM users WHERE id = ? LIMIT 1',
      [borrowerUserId]
    );
    if (!borrowers.length || borrowers[0].status !== 'active') {
      throw badRequest('Borrower account is not active');
    }
    if (!memberId) {
      const [members] = await connection.execute('SELECT id FROM members WHERE user_id = ? LIMIT 1', [borrowerUserId]);
      memberId = members[0]?.id || null;
    }

    const settings = await getSettings(connection);
    const dueAt = body.due_at
      ? toDbDateTime(body.due_at)
      : toDbDateTime(addDays(new Date(), number(settings.equipment_loan_period_days || 7)));
    const loanId = await equipmentModel.createLoan(connection, {
      assetId: id,
      borrowerUserId,
      memberId,
      issuedByUserId: user.id,
      issuedAt: toDbDateTime(new Date()),
      dueAt,
      issueCondition: body.issue_condition || asset.condition_grade,
      notes: body.notes || null
    });
    await equipmentModel.setAssetStatus(connection, id, 'issued');
    await logAudit({
      connection,
      userId: user.id,
      action: 'EQUIPMENT_ASSET_ISSUED',
      entityType: 'equipment_loan',
      entityId: loanId,
      details: { asset_id: id, borrower_user_id: borrowerUserId, due_at: dueAt },
      ip
    });
    return equipmentModel.findLoanById(loanId, connection);
  });
}

export async function returnLoan({ id, body = {}, user, ip = null }) {
  return withTransaction(async (connection) => {
    await connection.execute('SELECT id FROM equipment_loans WHERE id = ? FOR UPDATE', [id]);
    const loan = await equipmentModel.findLoanById(id, connection);
    if (!loan) throw notFound('Equipment loan not found');
    if (CLOSED_LOAN_STATUSES.includes(loan.status)) throw conflict('This loan has already been closed');

    const settings = await getSettings(connection);
    const graceHours = number(settings.equipment_grace_hours || 0);
    const returnedAt = body.returned_at ? toDbDateTime(body.returned_at) : toDbDateTime(new Date());
    const state = equipmentDueState(loan, returnedAt, graceHours);
    const feeDays = state === 'overdue'
      ? daysLate(addHours(toDate(loan.due_at), graceHours).toISOString(), parseDate(returnedAt))
      : 0;
    const estimatedFee = roundingMoney(feeDays * number(settings.late_fee_per_day || 0));
    const status = body.status === 'lost' ? 'lost' : 'returned';

    await equipmentModel.completeLoan(connection, id, {
      status,
      returnedAt,
      returnCondition: body.return_condition || null,
      daysLate: feeDays,
      estimatedFee,
      notes: body.notes || null
    });
    const assetStatus = status === 'lost'
      ? 'lost'
      : body.return_condition === 'damaged'
        ? 'maintenance'
        : 'available';
    await equipmentModel.setAssetStatus(connection, loan.asset_id, assetStatus);
    await logAudit({
      connection,
      userId: user.id,
      action: 'EQUIPMENT_LOAN_RETURNED',
      entityType: 'equipment_loan',
      entityId: id,
      details: { asset_id: loan.asset_id, state, days_late: feeDays, estimated_fee: estimatedFee },
      ip
    });
    return { ...(await equipmentModel.findLoanById(id, connection)), due_state: 'on_time' };
  });
}

export async function listLoans({ user, filters = {}, pagination = {}, options = {} }) {
  const settings = options.graceHours === undefined ? await getSettings() : null;
  const graceHours = number(options.graceHours ?? settings?.equipment_grace_hours ?? 0);
  const [rows, total] = await Promise.all([
    equipmentModel.listLoans(filters, pagination, options),
    equipmentModel.countLoans(filters, options)
  ]);
  return { rows: withDueStates(rows, new Date(), graceHours), total };
}

export async function overdueLoans({ graceHours = null } = {}) {
  const settings = graceHours === null ? await getSettings() : null;
  const resolvedGrace = number(graceHours ?? settings?.equipment_grace_hours ?? 0);
  const rows = await equipmentModel.listLoans({}, { limit: 200, offset: 0 }, {
    onlyOverdue: true,
    graceHours: resolvedGrace
  });
  return withDueStates(rows, new Date(), resolvedGrace);
}
