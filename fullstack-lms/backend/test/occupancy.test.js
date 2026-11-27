import test from 'node:test';
import assert from 'node:assert/strict';
import { occupancySummary } from '../src/services/occupancy.service.js';

const bookings = [
  {
    id: 991,
    booking_id: 991,
    member_id: 42,
    member_name: 'Avery Student',
    status: 'checked_in',
    checked_in_at: '2026-11-27 08:15:00'
  },
  {
    id: 992,
    member_id: 43,
    member_name: 'Blair Student',
    status: 'checked_in',
    checked_in_at: '2026-11-27 09:05:00'
  },
  {
    id: 993,
    member_id: 44,
    member_name: 'Casey Student',
    status: 'released',
    checked_in_at: '2026-11-27 07:00:00'
  }
];

test('occupancySummary returns privacy-safe aggregate output', () => {
  const summary = occupancySummary(bookings, [], 8);
  const json = JSON.stringify(summary);

  assert.equal(summary.source, 'checkin');
  assert.equal(summary.estimate, true);
  assert.equal(summary.checkin_count, 2);
  assert.equal(summary.occupied, 2);
  assert.equal(summary.available, 6);
  assert.equal(summary.occupancy_rate, 25);
  assert.deepEqual(Object.keys(summary).sort(), [
    'available', 'capacity', 'checkin_count', 'estimate',
    'occupied', 'occupancy_rate', 'sensor_count', 'source'
  ].sort());
  for (const secret of ['Avery Student', 'Blair Student', 'Casey Student', '991', '992', 'member_id', 'booking_id']) {
    assert.equal(json.includes(secret), false, `leaked ${secret}`);
  }
});

test('occupancySummary uses the latest sensor reading and honours exact flag', () => {
  const sensors = [
    { sensor_ref: 'CAM-A', recorded_by_user_id: 7, occupant_count: 3, is_estimate: true, recorded_at: '2026-11-27 08:00:00' },
    { sensor_ref: 'CAM-B', recorded_by_user_id: 7, occupant_count: 5, is_estimate: false, recorded_at: '2026-11-27 09:30:00' }
  ];
  const summary = occupancySummary(bookings, sensors, 10);

  assert.equal(summary.source, 'sensor');
  assert.equal(summary.estimate, false);
  assert.equal(summary.occupied, 5);
  assert.equal(summary.available, 5);
  assert.equal(summary.sensor_count, 2);
  assert.equal(summary.checkin_count, 2);
  assert.equal(JSON.stringify(summary).includes('CAM-B'), false);
});

test('occupancySummary clamps sensor counts to capacity and handles empty input', () => {
  const clamped = occupancySummary([], [{ occupant_count: 20, recorded_at: '2026-11-27 10:00:00' }], 6);
  assert.equal(clamped.occupied, 6);
  assert.equal(clamped.available, 0);
  assert.equal(clamped.occupancy_rate, 100);

  const empty = occupancySummary([], [], 12);
  assert.equal(empty.source, 'checkin');
  assert.equal(empty.estimate, true);
  assert.equal(empty.occupied, 0);
  assert.equal(empty.available, 12);
});
