import { withTransaction } from '../db/pool.js';
import { addDays, daysLate, roundingMoney, toDbDateTime } from '../utils/dates.js';
import { getSettings } from './settings.service.js';
import * as fineModel from '../models/fine.model.js';

export async function calculateLateAmount(dueAt, settings, now = new Date()) {
  const days = daysLate(dueAt, now);
  const rate = Number(settings.late_fee_per_day || 0);
  return { days, rate, amount: roundingMoney(days * rate) };
}

export async function accrueLateFine(connection, loan, settings, now = new Date()) {
  const { days, rate, amount } = await calculateLateAmount(loan.due_at, settings, now);
  if (days === 0 || amount <= 0) {
    await fineModel.removeUnpaidLateFine(connection, loan.id);
    return 0;
  }
  await fineModel.upsertLateFine(connection, {
    loanId: loan.id,
    memberId: loan.member_id,
    amount,
    daysLate: days,
    ratePerDay: rate
  });
  return amount;
}

export async function settleLateFineOnReturn(connection, loan, returnedAt, settings) {
  return accrueLateFine(connection, loan, settings, returnedAt);
}

export async function accrueAllLateFines() {
  return withTransaction(async (connection) => {
    const settings = await getSettings(connection);
    const loans = await fineModel.overdueLoansForAccrual(connection);
    let total = 0;
    for (const loan of loans) {
      total += await accrueLateFine(connection, loan, settings, new Date());
    }
    return { processed: loans.length, totalAccrued: roundingMoney(total) };
  });
}

export function defaultDueDate(settings, now = new Date()) {
  return addDays(now, Number(settings.loan_period_days || 14));
}

export function defaultDueDateString(settings, now = new Date()) {
  return toDbDateTime(defaultDueDate(settings, now));
}
