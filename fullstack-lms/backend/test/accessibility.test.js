import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeAccessibilityPreferences } from '../src/services/accessibility.service.js';

test('font scale and speech rate are clamped to safe ranges', () => {
  const low = sanitizeAccessibilityPreferences({ font_scale: 40, tts_rate: 0.1 });
  assert.equal(low.font_scale, 100);
  assert.equal(low.tts_rate, 0.5);

  const high = sanitizeAccessibilityPreferences({ font_scale: 500, tts_rate: 9 });
  assert.equal(high.font_scale, 200);
  assert.equal(high.tts_rate, 2);
});

test('invalid contrast and reading modes are rejected', () => {
  assert.throws(
    () => sanitizeAccessibilityPreferences({ contrast: 'ultra' }),
    /contrast must be normal or high/
  );
  assert.throws(
    () => sanitizeAccessibilityPreferences({ reading_mode: 'comic' }),
    /reading_mode must be/
  );
});

test('boolean flags and defaults are normalized', () => {
  const prefs = sanitizeAccessibilityPreferences({ tts_enabled: 'true', keyboard_shortcuts: 0 });
  assert.deepEqual(prefs, {
    font_scale: 100,
    contrast: 'normal',
    reading_mode: 'standard',
    tts_enabled: true,
    tts_rate: 1,
    keyboard_shortcuts: false
  });
});

test('non-numeric font size is rejected', () => {
  assert.throws(
    () => sanitizeAccessibilityPreferences({ font_scale: 'large' }),
    /font_scale must be a number/
  );
});
