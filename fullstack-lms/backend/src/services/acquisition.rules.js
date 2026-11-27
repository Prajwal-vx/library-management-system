export const APPROVABLE_STATUSES = ['pending', 'shortlisted'];

const number = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const normaliseIsbn = (value) => String(value ?? '').replace(/[\s-]/g, '').toUpperCase();

/**
 * Pure approval policy evaluation. No database or I/O is performed here so the
 * budget, duplicate-ISBN and eligibility rules can be unit tested directly.
 *
 * `policy` accepts:
 *   existingIsbns: array/Set of ISBNs already known to the catalogue
 *   duplicateIsbn: explicit boolean override
 *   budgetRequired: require a budget row when true
 *   eligibleStatuses: statuses that may be approved
 */
export function evaluateAcquisitionRequest(request = {}, budget = null, policy = {}) {
  const reasons = [];
  const title = String(request.title ?? '').trim();
  const author = String(request.author ?? '').trim();
  const isbn = String(request.isbn ?? '').trim();
  const quantity = Math.floor(number(request.quantity ?? 1));
  const price = Math.max(0, number(request.estimated_price ?? request.estimatedPrice ?? 0));
  const status = String(request.status ?? 'pending');
  const eligibleStatuses = Array.isArray(policy.eligibleStatuses)
    ? policy.eligibleStatuses
    : APPROVABLE_STATUSES;

  if (!title) reasons.push('title is required');
  // books.title, books.author and books.isbn are NOT NULL; never invent them.
  if (!author) reasons.push('author is required');
  if (!isbn) reasons.push('ISBN is required');
  if (quantity < 1) reasons.push('quantity must be at least 1');
  if (!eligibleStatuses.includes(status)) reasons.push(`status ${status} cannot be approved`);

  const knownIsbns = policy.existingIsbns instanceof Set
    ? [...policy.existingIsbns]
    : Array.isArray(policy.existingIsbns)
      ? policy.existingIsbns
      : [];
  const duplicateIsbn = Boolean(
    policy.duplicateIsbn ||
      (isbn && knownIsbns.some((candidate) => normaliseIsbn(candidate) === normaliseIsbn(isbn)))
  );
  if (duplicateIsbn) reasons.push('ISBN already exists in the catalogue');

  const cost = Math.round(price * quantity * 100) / 100;
  const hasBudget = Boolean(budget);
  const remaining = hasBudget
    ? Math.round(
        (number(budget.allocated_amount ?? budget.allocatedAmount) -
          number(budget.spent_amount ?? budget.spentAmount) -
          number(budget.committed_amount ?? budget.committedAmount)) *
          100
      ) / 100
    : 0;
  const budgetExceeded = hasBudget && cost > remaining;
  if (budgetExceeded) reasons.push('estimated cost exceeds the remaining budget');
  if (!hasBudget && policy.budgetRequired) reasons.push('budget is required for approval');

  return {
    eligible: reasons.length === 0,
    canApprove: reasons.length === 0,
    reasons,
    cost,
    remaining,
    duplicateIsbn,
    budgetExceeded
  };
}

export function summarizeAcquisitionRows(rows = []) {
  const summary = {
    requests: rows.length,
    approved: 0,
    ordered: 0,
    received: 0,
    requested_quantity: 0,
    received_quantity: 0,
    estimated_value: 0
  };
  rows.forEach((row) => {
    if (['approved', 'ordered', 'received'].includes(row.request_status)) summary.approved += 1;
    if (['ordered', 'received'].includes(row.request_status)) summary.ordered += 1;
    if (row.request_status === 'received' || Number(row.received_quantity) > 0) summary.received += 1;
    summary.requested_quantity += Number(row.requested_quantity || 0);
    summary.received_quantity += Number(row.received_quantity || 0);
    summary.estimated_value += Number(row.estimated_price || 0) * Number(row.requested_quantity || 0);
  });
  summary.estimated_value = Math.round(summary.estimated_value * 100) / 100;
  return summary;
}
