import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSharingPolicy } from '../src/utils/citations.js';

const at = new Date('2026-01-15T00:00:00Z');

const membership = (institutionId, consortiumName = 'REGIONAL', status = 'active', expiresAt = null) => ({
  institution_id: institutionId,
  consortium_name: consortiumName,
  status,
  expires_at: expiresAt
});

const policy = (overrides = {}) => ({
  id: 7,
  institution_id: 1,
  consortium_name: 'REGIONAL',
  allowed_institution_id: null,
  max_loan_days: 14,
  max_items: 5,
  allows_transfers: true,
  requires_verification: true,
  status: 'active',
  ...overrides
});

test('allowed request is capped by the active policy', () => {
  const result = evaluateSharingPolicy({
    policies: [policy()],
    memberships: [membership(1), membership(2)],
    ownerInstitutionId: 1,
    requesterInstitutionId: 2,
    loanDays: 10,
    at
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'allowed');
  assert.equal(result.policy_id, 7);
  assert.equal(result.max_loan_days, 14);
  assert.equal(result.effective_loan_days, 10);
});

test('loan period beyond the policy cap is denied', () => {
  const result = evaluateSharingPolicy({
    policies: [policy()],
    memberships: [membership(1), membership(2)],
    ownerInstitutionId: 1,
    requesterInstitutionId: 2,
    loanDays: 21,
    at
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'loan_period_exceeded');
  assert.equal(result.max_loan_days, 14);
});

test('disabled and missing policies deny the request', () => {
  const disabled = evaluateSharingPolicy({
    policies: [policy({ status: 'disabled' })],
    memberships: [membership(1), membership(2)],
    ownerInstitutionId: 1,
    requesterInstitutionId: 2,
    loanDays: 7,
    at
  });
  assert.equal(disabled.allowed, false);
  assert.equal(disabled.reason, 'no_active_policy');

  const missing = evaluateSharingPolicy({
    policies: [],
    memberships: [membership(1), membership(2)],
    ownerInstitutionId: 1,
    requesterInstitutionId: 2,
    loanDays: 7,
    at
  });
  assert.equal(missing.allowed, false);
  assert.equal(missing.reason, 'no_active_policy');
});

test('institution without an active consortium membership is unauthorized', () => {
  const result = evaluateSharingPolicy({
    policies: [policy()],
    memberships: [membership(1)],
    ownerInstitutionId: 1,
    requesterInstitutionId: 2,
    loanDays: 7,
    at
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'institution_not_authorized');
});

test('expired membership cannot authorize a loan', () => {
  const result = evaluateSharingPolicy({
    policies: [policy()],
    memberships: [membership(1), membership(2, 'REGIONAL', 'active', '2026-01-01')],
    ownerInstitutionId: 1,
    requesterInstitutionId: 2,
    loanDays: 7,
    at
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'institution_not_authorized');
});

test('explicit per-institution policies only allow the named institution', () => {
  const namedPolicy = policy({ consortium_name: null, allowed_institution_id: 3 });
  const denied = evaluateSharingPolicy({
    policies: [namedPolicy],
    memberships: [membership(1), membership(2)],
    ownerInstitutionId: 1,
    requesterInstitutionId: 2,
    loanDays: 7,
    at
  });
  assert.equal(denied.allowed, false);
  assert.equal(denied.reason, 'no_active_policy');

  const allowed = evaluateSharingPolicy({
    policies: [namedPolicy],
    memberships: [],
    ownerInstitutionId: 1,
    requesterInstitutionId: 3,
    loanDays: 7,
    at
  });
  assert.equal(allowed.allowed, true);
});

test('same-institution and invalid requests are denied', () => {
  const same = evaluateSharingPolicy({
    policies: [policy()],
    memberships: [membership(1)],
    ownerInstitutionId: 1,
    requesterInstitutionId: 1,
    loanDays: 7,
    at
  });
  assert.equal(same.reason, 'same_institution');

  const badDays = evaluateSharingPolicy({
    policies: [policy()],
    memberships: [membership(1), membership(2)],
    ownerInstitutionId: 1,
    requesterInstitutionId: 2,
    loanDays: 0,
    at
  });
  assert.equal(badDays.reason, 'invalid_loan_period');
});

test('item limit and transfer permissions are enforced', () => {
  const tooMany = evaluateSharingPolicy({
    policies: [policy()],
    memberships: [membership(1), membership(2)],
    ownerInstitutionId: 1,
    requesterInstitutionId: 2,
    loanDays: 7,
    items: 6,
    at
  });
  assert.equal(tooMany.reason, 'item_limit_exceeded');

  const noTransfer = evaluateSharingPolicy({
    policies: [policy({ allows_transfers: false })],
    memberships: [membership(1), membership(2)],
    ownerInstitutionId: 1,
    requesterInstitutionId: 2,
    loanDays: 7,
    wantsTransfer: true,
    at
  });
  assert.equal(noTransfer.allowed, false);
  assert.equal(noTransfer.reason, 'transfers_not_allowed');
});
