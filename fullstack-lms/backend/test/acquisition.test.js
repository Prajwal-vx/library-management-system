import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAcquisitionRequest, summarizeAcquisitionRows } from '../src/services/acquisition.rules.js';

const request = (overrides = {}) => ({
  title: 'Clean Code',
  author: 'Robert C. Martin',
  isbn: '9780132350884',
  quantity: 2,
  estimated_price: 40,
  status: 'shortlisted',
  ...overrides
});

const budget = (overrides = {}) => ({
  allocated_amount: 200,
  spent_amount: 80,
  committed_amount: 20,
  ...overrides
});

test('evaluateAcquisitionRequest rejects a cost above the remaining budget', () => {
  const result = evaluateAcquisitionRequest(request({ estimated_price: 60 }), budget(), {});
  assert.equal(result.eligible, false);
  assert.equal(result.budgetExceeded, true);
  assert.equal(result.cost, 120);
  assert.equal(result.remaining, 100);
  assert.ok(result.reasons.includes('estimated cost exceeds the remaining budget'));
});

test('evaluateAcquisitionRequest rejects a duplicate ISBN regardless of formatting', () => {
  const result = evaluateAcquisitionRequest(
    request({ isbn: '978-0-13-235088-4' }),
    budget(),
    { existingIsbns: new Set(['9780132350884']) }
  );
  assert.equal(result.eligible, false);
  assert.equal(result.duplicateIsbn, true);
  assert.ok(result.reasons.includes('ISBN already exists in the catalogue'));
});

test('evaluateAcquisitionRequest approves an eligible request and reserves the cost', () => {
  const result = evaluateAcquisitionRequest(request(), budget(), {});
  assert.equal(result.eligible, true);
  assert.equal(result.canApprove, true);
  assert.equal(result.duplicateIsbn, false);
  assert.equal(result.budgetExceeded, false);
  assert.equal(result.cost, 80);
  assert.deepEqual(result.reasons, []);
});

test('evaluateAcquisitionRequest enforces eligibility and required budget policy', () => {
  const wrongStatus = evaluateAcquisitionRequest(request({ status: 'rejected' }), budget(), {});
  assert.equal(wrongStatus.eligible, false);
  assert.ok(wrongStatus.reasons.some((reason) => reason.includes('cannot be approved')));

  const missingBudget = evaluateAcquisitionRequest(request(), null, { budgetRequired: true });
  assert.equal(missingBudget.eligible, false);
  assert.ok(missingBudget.reasons.includes('budget is required for approval'));

  const missingAuthor = evaluateAcquisitionRequest(request({ author: null }), budget(), {});
  assert.equal(missingAuthor.eligible, false);
  assert.ok(missingAuthor.reasons.includes('author is required'));
});

test('summarizeAcquisitionRows counts requests, quantities and estimated value', () => {
  const summary = summarizeAcquisitionRows([
    { request_status: 'approved', requested_quantity: 2, estimated_price: 10, received_quantity: 0 },
    { request_status: 'received', requested_quantity: 3, estimated_price: 20, received_quantity: 3 }
  ]);
  assert.equal(summary.requests, 2);
  assert.equal(summary.approved, 2);
  assert.equal(summary.received, 1);
  assert.equal(summary.requested_quantity, 5);
  assert.equal(summary.received_quantity, 3);
  assert.equal(summary.estimated_value, 80);
});
