import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRetention, canViewReadingHistory } from '../src/services/privacy.service.js';

const DAY = 86_400_000;
const now = new Date('2026-11-27T00:00:00.000Z');
const recordDate = new Date('2026-10-28T00:00:00.000Z'); // 30 days before now

test('evaluateRetention keeps records inside the retention window', () => {
  const result = evaluateRetention(new Date(recordDate.getTime() + DAY), { retention_days: 30, action: 'delete' }, now);
  assert.equal(result.action, 'keep');
  assert.equal(result.expired, false);
  assert.equal(result.age_days, 29);
});

test('evaluateRetention deletes at the exact boundary and beyond it', () => {
  const exact = evaluateRetention(recordDate, { retention_days: 30, action: 'delete' }, now);
  assert.equal(exact.action, 'delete');
  assert.equal(exact.expired, true);
  assert.equal(exact.age_days, 30);

  const later = evaluateRetention(new Date(recordDate.getTime() - DAY), { retention_days: 30, action: 'delete' }, now);
  assert.equal(later.action, 'delete');
  assert.equal(later.age_days, 31);
});

test('evaluateRetention applies anonymize and never purges by itself', () => {
  const result = evaluateRetention(recordDate, { retention_days: 30, action: 'anonymize' }, now);
  assert.equal(result.action, 'anonymize');
  assert.equal(result.expired, true);
  assert.equal('deleted_at' in result, false);
});

test('evaluateRetention treats zero-day policies as immediately expired', () => {
  const result = evaluateRetention(now, { retention_days: 0, action: 'delete' }, now);
  assert.equal(result.action, 'delete');
  assert.equal(result.age_days, 0);
});

test('evaluateRetention rejects invalid dates', () => {
  assert.throws(() => evaluateRetention('not-a-date', { retention_days: 30 }, now));
});

test('canViewReadingHistory honours the chosen visibility level', () => {
  assert.equal(canViewReadingHistory('private', 'admin', false), false);
  assert.equal(canViewReadingHistory('private', 'admin', true), true);
  assert.equal(canViewReadingHistory('staff', 'librarian', false), true);
  assert.equal(canViewReadingHistory('staff', 'faculty', false), false);
  assert.equal(canViewReadingHistory('faculty', 'faculty', false), true);
  assert.equal(canViewReadingHistory('everyone', 'member', false), true);
});
