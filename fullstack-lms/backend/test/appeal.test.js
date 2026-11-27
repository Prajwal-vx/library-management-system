import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decideFineAppeal,
  decideRenewalRequest,
  evaluateFineAppeal,
  evaluateRenewalEligibility
} from '../src/services/appeal.service.js';

const now = new Date('2026-06-15T10:00:00.000Z');
const settings = {
  max_renewals: '2',
  renewal_days: '7',
  renewal_overdue_limit_days: '0',
  fine_appeal_max_per_member: '2',
  fine_appeal_first_time_cap_pct: '50',
  fine_appeal_calculation_tolerance: '0.01'
};

function loan(overrides = {}) {
  return {
    id: 1,
    member_id: 5,
    book_id: 9,
    status: 'active',
    due_at: '2026-06-20 10:00:00',
    renewals_count: 0,
    returned_at: null,
    ...overrides
  };
}

test('a waiting reservation blocks renewal', () => {
  const result = evaluateRenewalEligibility(loan(), [{ id: 3, book_id: 9, status: 'pending' }], settings, now);
  assert.equal(result.eligible, false);
  assert.equal(result.outcome, 'blocked_by_reservation');
  assert.match(result.reasons[0], /reserved/i);
});

test('renewal maximum is enforced from settings', () => {
  const result = evaluateRenewalEligibility(loan({ renewals_count: 2 }), [], settings, now);
  assert.equal(result.eligible, false);
  assert.equal(result.outcome, 'blocked_max_renewals');
  assert.equal(result.max_renewals, 2);
});

test('overdue limit blocks renewal past the allowed window', () => {
  const result = evaluateRenewalEligibility(
    loan({ due_at: '2026-06-10 10:00:00' }),
    [],
    settings,
    now
  );
  assert.equal(result.eligible, false);
  assert.equal(result.outcome, 'blocked_overdue_limit');
  assert.equal(result.overdue_days, 5);
});

test('an eligible renewal returns the computed next due date', () => {
  const result = evaluateRenewalEligibility(loan(), [], settings, now);
  assert.equal(result.eligible, true);
  assert.equal(result.outcome, 'eligible');
  assert.equal(result.next_due_at, '2026-06-27 10:00:00');
});

test('a first-time fine dispute is allowed with a capped adjustment', () => {
  const fine = { id: 7, amount: 20, status: 'unpaid', reason: 'damage' };
  const result = evaluateFineAppeal(fine, { id: 5, status: 'active' }, [], settings);
  assert.equal(result.eligible, true);
  assert.equal(result.outcome, 'eligible_first_time');
  assert.equal(result.first_time, true);
  assert.equal(result.max_adjustment, 10);
});

test('a duplicate or over-limit fine dispute is blocked', () => {
  const fine = { id: 7, amount: 20, status: 'unpaid', reason: 'damage' };
  const member = { id: 5, status: 'active' };
  const duplicate = evaluateFineAppeal(
    fine,
    member,
    [{ id: 1, fine_id: 7, status: 'rejected' }],
    settings
  );
  assert.equal(duplicate.outcome, 'blocked_duplicate');

  const overLimit = evaluateFineAppeal(
    { ...fine, id: 8 },
    member,
    [
      { id: 1, fine_id: 7, status: 'approved' },
      { id: 2, fine_id: 9, status: 'rejected' }
    ],
    settings
  );
  assert.equal(overLimit.outcome, 'blocked_dispute_limit');
});

test('a late fine calculation error permits adjustment down to the expected amount', () => {
  const fine = { id: 11, amount: 12, status: 'unpaid', reason: 'late', days_late: 4, rate_per_day: 0.5 };
  const result = evaluateFineAppeal(fine, { id: 5, status: 'active' }, [], settings);
  assert.equal(result.outcome, 'eligible_calculation_error');
  assert.equal(result.expected_amount, 2);
  assert.equal(result.max_adjustment, 10);
});

test('only staff may decide renewal or fine appeals', async () => {
  await assert.rejects(
    () => decideRenewalRequest({
      id: 1,
      decision: 'approve',
      decisionNotes: 'This explanation is long enough',
      actorRole: 'member',
      userId: 5
    }),
    /Only library staff/
  );
  await assert.rejects(
    () => decideFineAppeal({
      id: 1,
      decision: 'approve',
      decisionNotes: 'This explanation is long enough',
      actorRole: 'faculty',
      userId: 5
    }),
    /Only library staff/
  );
});
