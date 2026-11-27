import { test } from 'node:test';
import assert from 'node:assert/strict';
import { equipmentDueState, withDueStates } from '../src/services/equipment.rules.js';

const now = new Date('2026-06-01T12:00:00Z');
const loan = (overrides = {}) => ({
  due_at: '2026-06-01T15:00:00Z',
  status: 'active',
  ...overrides
});

test('equipmentDueState reports on_time well before the due date', () => {
  assert.equal(equipmentDueState(loan({ due_at: '2026-06-04T15:00:00Z' }), now, 2), 'on_time');
});

test('equipmentDueState reports due_soon within 24 hours of the due date', () => {
  assert.equal(equipmentDueState(loan(), now, 2), 'due_soon');
  assert.equal(equipmentDueState(loan({ due_at: '2026-06-01 15:00:00' }), now, 2), 'due_soon');
});

test('equipmentDueState honours the grace period before reporting overdue', () => {
  const justAfter = new Date('2026-06-01T13:00:00Z');
  // Within grace the loan is due now but not yet chargeably overdue.
  assert.equal(equipmentDueState(loan(), justAfter, 2), 'due_soon');
  assert.equal(equipmentDueState(loan(), new Date('2026-06-01T17:01:00Z'), 2), 'overdue');
  assert.equal(equipmentDueState(loan(), new Date('2026-06-01T15:01:00Z'), 0), 'overdue');
});

test('equipmentDueState treats closed loans as on_time', () => {
  assert.equal(
    equipmentDueState(loan({ status: 'returned', returned_at: '2026-06-01T16:00:00Z' }), now, 0),
    'on_time'
  );
  assert.equal(equipmentDueState(loan({ status: 'lost' }), now, 0), 'on_time');
});

test('withDueStates decorates each loan with a due_state', () => {
  const rows = [loan(), loan({ status: 'returned', returned_at: '2026-06-01T14:00:00Z' })];
  const decorated = withDueStates(rows, now, 2);
  assert.deepEqual(
    decorated.map((row) => row.due_state),
    ['due_soon', 'on_time']
  );
  assert.equal(rows[0].due_state, undefined);
});
