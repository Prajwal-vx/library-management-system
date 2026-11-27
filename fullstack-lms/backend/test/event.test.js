import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventCapacityStatus, summarizeRegistrations } from '../src/services/event.rules.js';

const registrations = (statuses) => statuses.map((status, index) => ({ id: index + 1, status }));
const event = (overrides = {}) => ({ capacity: 3, status: 'published', waitlist_enabled: true, ...overrides });

test('eventCapacityStatus reports open while places remain', () => {
  assert.equal(eventCapacityStatus(event(), registrations(['registered', 'registered'])), 'open');
});

test('eventCapacityStatus reports full when capacity is reached without a waitlist', () => {
  const fullEvent = event({ waitlist_enabled: false });
  assert.equal(eventCapacityStatus(fullEvent, registrations(['registered', 'attended', 'registered'])), 'full');
});

test('eventCapacityStatus reports waitlist when capacity is reached with a waitlist', () => {
  assert.equal(eventCapacityStatus(event(), registrations(['registered', 'registered', 'attended'])), 'waitlist');
});

test('eventCapacityStatus reports cancelled events as cancelled', () => {
  assert.equal(eventCapacityStatus(event({ status: 'cancelled' }), registrations(['registered'])), 'cancelled');
});

test('eventCapacityStatus treats capacity 0 as unlimited and accepts counts objects', () => {
  assert.equal(eventCapacityStatus(event({ capacity: 0 }), registrations(['registered'])), 'open');
  assert.equal(eventCapacityStatus(event(), { confirmed_count: 3 }), 'waitlist');
  assert.equal(eventCapacityStatus(event({ waitlist_enabled: false }), { confirmed_count: 3 }), 'full');
});

test('summarizeRegistrations counts each participation status', () => {
  const summary = summarizeRegistrations(
    registrations(['registered', 'waitlisted', 'attended', 'no_show', 'cancelled'])
  );
  assert.deepEqual(summary, {
    registered: 1,
    waitlisted: 1,
    attended: 1,
    cancelled: 1,
    no_show: 1,
    total: 5
  });
});
