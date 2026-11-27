import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateKioskEligibility } from '../src/services/kiosk.service.js';

const NOW = new Date('2026-01-15T10:00:00Z');

const activeMember = (overrides = {}) => ({
  id: 12,
  status: 'active',
  user_status: 'active',
  membership_expires_at: '2027-12-31',
  ...overrides
});

const availableCopy = (overrides = {}) => ({
  id: 34,
  book_id: 5,
  status: 'available',
  book_is_active: true,
  ...overrides
});

test('evaluateKioskEligibility allows an active member with an available copy', () => {
  const result = evaluateKioskEligibility(activeMember(), availableCopy(), {
    action: 'issue',
    now: NOW
  });
  assert.equal(result.eligible, true);
  assert.equal(result.code, null);
  assert.equal(result.checks.member.ok, true);
  assert.equal(result.checks.copy.ok, true);
  assert.equal(result.action, 'issue');
});

test('evaluateKioskEligibility rejects a deactivated member', () => {
  const result = evaluateKioskEligibility(
    activeMember({ status: 'deactivated' }),
    availableCopy(),
    { now: NOW }
  );
  assert.equal(result.eligible, false);
  assert.equal(result.code, 'MEMBER_INACTIVE');
  assert.equal(result.checks.member.ok, false);
  assert.equal(result.checks.copy.ok, true);
});

test('evaluateKioskEligibility rejects an unavailable copy for issue but allows return', () => {
  const issuedCopy = availableCopy({ status: 'issued' });
  const issue = evaluateKioskEligibility(activeMember(), issuedCopy, { action: 'issue', now: NOW });
  assert.equal(issue.eligible, false);
  assert.equal(issue.code, 'COPY_UNAVAILABLE');
  assert.equal(issue.checks.member.ok, true);

  const returned = evaluateKioskEligibility(activeMember(), issuedCopy, { action: 'return', now: NOW });
  assert.equal(returned.eligible, true);
});

test('evaluateKioskEligibility rejects blocked member and blocked copy statuses', () => {
  const blockedMember = evaluateKioskEligibility(
    activeMember({ blocked: true, status: 'active' }),
    availableCopy(),
    { now: NOW }
  );
  assert.equal(blockedMember.eligible, false);
  assert.equal(blockedMember.code, 'MEMBER_BLOCKED');

  const lostCopy = evaluateKioskEligibility(
    activeMember(),
    availableCopy({ status: 'lost' }),
    { now: NOW }
  );
  assert.equal(lostCopy.eligible, false);
  assert.equal(lostCopy.code, 'COPY_BLOCKED');
});

test('evaluateKioskEligibility ignores client-supplied eligibility flags and expired memberships', () => {
  const injected = evaluateKioskEligibility(
    activeMember({ status: 'deactivated' }),
    availableCopy(),
    { now: NOW, eligible: true, isEligible: true, member_eligible: true }
  );
  assert.equal(injected.eligible, false);

  const expired = evaluateKioskEligibility(
    activeMember({ membership_expires_at: '2025-01-01' }),
    availableCopy(),
    { now: NOW }
  );
  assert.equal(expired.code, 'MEMBERSHIP_EXPIRED');
});
