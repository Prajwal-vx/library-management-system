import { badRequest, forbidden, notFound } from '../utils/errors.js';
import { isStaffRole } from '../middleware/roles.js';

// Loading DB modules on demand keeps the sanitizer usable in DB-free unit tests.
const loadPool = () => import('../db/pool.js');
const loadModel = () => import('../models/accessibility.model.js');

async function audit(entry) {
  const { logAudit } = await import('../utils/audit.js');
  return logAudit(entry);
}

export const ACCESSIBILITY_FORMATS = ['html', 'epub', 'pdf_tagged', 'large_print', 'braille', 'audio', 'docx'];
export const SUPPORT_STATUSES = ['available', 'in_progress', 'not_supported'];
export const READING_MODES = ['standard', 'dyslexia_friendly', 'sepia'];
export const CONTRAST_MODES = ['normal', 'high'];

export const DEFAULT_ACCESSIBILITY_PREFERENCES = Object.freeze({
  font_scale: 100,
  contrast: 'normal',
  reading_mode: 'standard',
  tts_enabled: false,
  tts_rate: 1,
  keyboard_shortcuts: true
});

const FONT_MIN = 100;
const FONT_MAX = 200;
const TTS_RATE_MIN = 0.5;
const TTS_RATE_MAX = 2;

function booleanValue(value, field) {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || String(value).toLowerCase() === 'true') return true;
  if (value === 0 || value === '0' || String(value).toLowerCase() === 'false') return false;
  throw badRequest(`${field} must be a boolean`);
}

/**
 * Pure sanitizer used by the API before persisting preferences.
 * Out-of-range numeric values are clamped; invalid enum values are rejected.
 */
export function sanitizeAccessibilityPreferences(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw badRequest('Preferences must be an object');
  }
  const source = input.preferences && typeof input.preferences === 'object'
    ? { ...input, ...input.preferences }
    : input;

  const rawFont = source.font_scale ?? source.font_size ?? source.fontSize ?? DEFAULT_ACCESSIBILITY_PREFERENCES.font_scale;
  const fontScale = Number(rawFont);
  if (!Number.isFinite(fontScale)) throw badRequest('font_scale must be a number');

  const rawRate = source.tts_rate ?? DEFAULT_ACCESSIBILITY_PREFERENCES.tts_rate;
  const ttsRate = Number(rawRate);
  if (!Number.isFinite(ttsRate)) throw badRequest('tts_rate must be a number');

  const contrast = source.contrast ?? DEFAULT_ACCESSIBILITY_PREFERENCES.contrast;
  if (!CONTRAST_MODES.includes(contrast)) {
    throw badRequest('contrast must be normal or high', { field: 'contrast', value: contrast });
  }
  const readingMode = source.reading_mode ?? source.mode ?? DEFAULT_ACCESSIBILITY_PREFERENCES.reading_mode;
  if (!READING_MODES.includes(readingMode)) {
    throw badRequest('reading_mode must be standard, dyslexia_friendly or sepia', {
      field: 'reading_mode',
      value: readingMode
    });
  }

  const ttsEnabled = booleanValue(source.tts_enabled, 'tts_enabled');
  const keyboardShortcuts = booleanValue(source.keyboard_shortcuts, 'keyboard_shortcuts');

  return {
    font_scale: Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(fontScale))),
    contrast,
    reading_mode: readingMode,
    tts_enabled: ttsEnabled ?? DEFAULT_ACCESSIBILITY_PREFERENCES.tts_enabled,
    tts_rate: Math.round(Math.min(TTS_RATE_MAX, Math.max(TTS_RATE_MIN, ttsRate)) * 100) / 100,
    keyboard_shortcuts: keyboardShortcuts ?? DEFAULT_ACCESSIBILITY_PREFERENCES.keyboard_shortcuts
  };
}

export function toPreferences(row) {
  return sanitizeAccessibilityPreferences({
    font_scale: row?.font_scale ?? DEFAULT_ACCESSIBILITY_PREFERENCES.font_scale,
    contrast: row?.contrast ?? DEFAULT_ACCESSIBILITY_PREFERENCES.contrast,
    reading_mode: row?.reading_mode ?? DEFAULT_ACCESSIBILITY_PREFERENCES.reading_mode,
    tts_enabled: row?.tts_enabled ?? DEFAULT_ACCESSIBILITY_PREFERENCES.tts_enabled,
    tts_rate: row?.tts_rate ?? DEFAULT_ACCESSIBILITY_PREFERENCES.tts_rate,
    keyboard_shortcuts: row?.keyboard_shortcuts ?? DEFAULT_ACCESSIBILITY_PREFERENCES.keyboard_shortcuts
  });
}

function safeParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export async function getPreferences(userId) {
  const model = await loadModel();
  return toPreferences(await model.findPreferences(userId));
}

export async function savePreferences({ userId, input, ip = null }) {
  const { withTransaction } = await loadPool();
  const model = await loadModel();
  return withTransaction(async (connection) => {
    const current = toPreferences(await model.findPreferences(userId, connection));
    const clean = sanitizeAccessibilityPreferences({ ...current, ...input });
    const row = await model.upsertPreferences(connection, userId, clean);
    await audit({
      connection,
      userId,
      action: 'ACCESSIBILITY_PREFERENCES_UPDATED',
      entityType: 'accessibility_preferences',
      entityId: Number(userId),
      details: clean,
      ip
    });
    return toPreferences(row);
  });
}

export async function listFormats({ user = {}, query = {} } = {}) {
  const model = await loadModel();
  const includeUnavailable = isStaffRole(user.role) && Boolean(query.include_unavailable);
  const rows = await model.listFormats({
    bookId: query.book_id || null,
    includeUnavailable
  });
  return rows.map((row) => ({
    ...row,
    metadata: row.metadata && typeof row.metadata === 'string' ? safeParse(row.metadata) : row.metadata
  }));
}

export function assertStaffRole(actorRole) {
  if (!isStaffRole(actorRole)) throw forbidden('Only library staff can publish accessible formats');
}

export async function createFormat({
  title,
  bookId = null,
  format,
  supportStatus = 'available',
  language = 'en',
  sourceUrl = null,
  legalBasis = null,
  notes = null,
  metadata = null,
  actorRole,
  userId,
  ip = null
}) {
  assertStaffRole(actorRole);
  if (!ACCESSIBILITY_FORMATS.includes(format)) throw badRequest('Invalid accessible format');
  if (!SUPPORT_STATUSES.includes(supportStatus)) throw badRequest('Invalid support_status');

  const { withTransaction } = await loadPool();
  const model = await loadModel();
  return withTransaction(async (connection) => {
    if (bookId) {
      const [books] = await connection.execute('SELECT id FROM books WHERE id = ? LIMIT 1', [bookId]);
      if (!books.length) throw notFound('Book not found');
    }
    const id = await model.insertFormat(connection, {
      bookId,
      title: String(title || '').trim(),
      format,
      supportStatus,
      language: String(language || 'en').trim() || 'en',
      sourceUrl,
      legalBasis,
      notes,
      metadata,
      createdBy: userId
    });
    await audit({
      connection,
      userId,
      action: 'ACCESSIBLE_FORMAT_CREATED',
      entityType: 'accessible_format',
      entityId: id,
      details: { bookId, title, format, supportStatus, legalBasis },
      ip
    });
    return model.findFormat(id, connection);
  });
}
