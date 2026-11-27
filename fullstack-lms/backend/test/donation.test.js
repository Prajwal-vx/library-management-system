import test from 'node:test';
import assert from 'node:assert/strict';
import { donationDecision, DEFAULT_DONATION_POLICY } from '../src/services/donation.service.js';

const offer = {
  id: 12,
  member_id: 8,
  community_book_id: 31,
  offer_type: 'donation',
  title: 'Atlas of Stars',
  condition_grade: 'good'
};

test('donationDecision accepts an inspected good book into separate inventory', () => {
  const result = donationDecision(offer, { recommendation: 'accepted', condition_grade: 'good' }, {});
  assert.equal(result.decision, 'accepted');
  assert.equal(result.inventory_source, 'donation');
  assert.equal(result.separate_inventory, true);
  assert.equal(result.waiver_credits_awarded, 0);
  assert.equal(result.integration_point.community_book_id, 31);
});

test('donationDecision rejects damaged books by policy', () => {
  const result = donationDecision(offer, { recommendation: 'accepted', condition_grade: 'damaged' }, DEFAULT_DONATION_POLICY);
  assert.equal(result.decision, 'rejected');
  assert.equal(result.inventory_source, null);
  assert.equal(result.separate_inventory, false);
});

test('donationDecision flags needs_repair inspections and missing inspections', () => {
  const inspected = donationDecision(offer, { recommendation: 'needs_repair', condition_grade: 'worn' }, {});
  assert.equal(inspected.decision, 'needs_repair');
  assert.equal(inspected.separate_inventory, false);

  const missing = donationDecision(offer, {}, {});
  assert.equal(missing.decision, 'needs_repair');
  assert.match(missing.reason, /Inspection is required/);
});

test('donationDecision can accept without inspection when policy allows it', () => {
  const result = donationDecision(offer, {}, { require_inspection: false });
  assert.equal(result.decision, 'accepted');
  assert.equal(result.separate_inventory, true);
});

test('donationDecision tags exchange offers separately from regular stock', () => {
  const exchange = { ...offer, offer_type: 'exchange' };
  const result = donationDecision(exchange, { recommendation: 'accepted', condition_grade: 'worn' }, {});
  assert.equal(result.decision, 'accepted');
  assert.equal(result.inventory_source, 'exchange');
  assert.equal(result.separate_inventory, true);
  assert.equal(result.waiver_credits_awarded, 0);
});
