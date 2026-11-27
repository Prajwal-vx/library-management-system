import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeReadingProgress } from '../src/utils/citations.js';

test('course progress summary is empty for a student with no assigned books', () => {
  assert.deepEqual(summarizeReadingProgress([]), {
    total: 0,
    completed: 0,
    in_progress: 0,
    available: 0,
    completion_percent: 0
  });
});

test('course progress summary counts only explicit statuses and availability', () => {
  const rows = [
    { progress_status: 'completed', is_available: true },
    { progress_status: 'completed', is_available: false },
    { progress_status: 'in_progress', is_available: true },
    { progress_status: 'not_started', is_available: false }
  ];
  assert.deepEqual(summarizeReadingProgress(rows), {
    total: 4,
    completed: 2,
    in_progress: 1,
    available: 2,
    completion_percent: 50
  });
});

test('course progress summary rounds completion percentages without inventing progress', () => {
  const rows = [
    { progress_status: 'completed', is_available: true },
    { progress_status: 'not_started', is_available: true },
    { progress_status: 'not_started', is_available: true }
  ];
  assert.equal(summarizeReadingProgress(rows).completion_percent, 33);
  assert.equal(summarizeReadingProgress(rows).completed, 1);
});
