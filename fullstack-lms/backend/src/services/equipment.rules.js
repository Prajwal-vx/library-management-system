export const SOON_WINDOW_MS = 24 * 60 * 60 * 1000;
export const CLOSED_LOAN_STATUSES = ['returned', 'lost', 'cancelled'];

const number = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function parseLoanDate(value) {
  if (value instanceof Date) return value;
  const text = String(value ?? '');
  const mysqlDateTime = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(text);
  return new Date(mysqlDateTime ? `${text.replace(' ', 'T')}Z` : text);
}

/**
 * Pure due-state helper. `graceHours` extends the due time before a loan is
 * considered chargeably overdue; a loan is "due soon" within 24 hours before
 * its due time and stays "due soon" through the grace window after it.
 * Returned/lost/cancelled loans are always `on_time`.
 */
export function equipmentDueState(loan = {}, now = new Date(), graceHours = 0) {
  if (loan.returned_at || CLOSED_LOAN_STATUSES.includes(String(loan.status || ''))) return 'on_time';
  const due = parseLoanDate(loan.due_at).getTime();
  const current = parseLoanDate(now).getTime();
  if (!Number.isFinite(due) || !Number.isFinite(current)) return 'on_time';
  if (current > due + Math.max(0, number(graceHours)) * 60 * 60 * 1000) return 'overdue';
  if (current >= due - SOON_WINDOW_MS) return 'due_soon';
  return 'on_time';
}

export function withDueStates(loans = [], now = new Date(), graceHours = 0) {
  return loans.map((loan) => ({ ...loan, due_state: equipmentDueState(loan, now, graceHours) }));
}
