import { pool } from '../db/pool.js';

const PREFERENCES_SELECT = `user_id, font_scale, contrast, reading_mode, tts_enabled,
  tts_rate, keyboard_shortcuts, updated_at`;

const FORMAT_SELECT = `af.id, af.book_id, af.title, af.format, af.support_status, af.language,
  af.source_url, af.legal_basis, af.notes, af.metadata, af.created_by_user_id,
  af.created_at, af.updated_at, b.title AS book_title, u.name AS created_by_name`;

const FORMAT_JOINS = `FROM accessible_formats af
  LEFT JOIN books b ON b.id = af.book_id
  LEFT JOIN users u ON u.id = af.created_by_user_id`;

export function findPreferences(userId, connection = pool) {
  return connection.execute(
    `SELECT ${PREFERENCES_SELECT} FROM accessibility_preferences WHERE user_id = ? LIMIT 1`,
    [userId]
  ).then(([rows]) => rows[0] || null);
}

export async function upsertPreferences(connection, userId, prefs) {
  await connection.execute(
    `INSERT INTO accessibility_preferences
       (user_id, font_scale, contrast, reading_mode, tts_enabled, tts_rate, keyboard_shortcuts)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       font_scale = VALUES(font_scale),
       contrast = VALUES(contrast),
       reading_mode = VALUES(reading_mode),
       tts_enabled = VALUES(tts_enabled),
       tts_rate = VALUES(tts_rate),
       keyboard_shortcuts = VALUES(keyboard_shortcuts)`,
    [
      userId,
      prefs.font_scale,
      prefs.contrast,
      prefs.reading_mode,
      prefs.tts_enabled ? 1 : 0,
      prefs.tts_rate,
      prefs.keyboard_shortcuts ? 1 : 0
    ]
  );
  return findPreferences(userId, connection);
}

export function listFormats({ bookId = null, includeUnavailable = false } = {}) {
  const clauses = [];
  const params = [];
  if (!includeUnavailable) clauses.push("af.support_status = 'available'");
  if (bookId) {
    clauses.push('af.book_id = ?');
    params.push(bookId);
  }
  const clause = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return pool.execute(
    `SELECT ${FORMAT_SELECT} ${FORMAT_JOINS} ${clause}
      ORDER BY af.support_status ASC, af.title ASC, af.id ASC`,
    params
  ).then(([rows]) => rows);
}

export async function insertFormat(connection, data) {
  const [result] = await connection.execute(
    `INSERT INTO accessible_formats
       (book_id, title, format, support_status, language, source_url, legal_basis, notes, metadata, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.bookId || null,
      data.title,
      data.format,
      data.supportStatus || 'available',
      data.language || 'en',
      data.sourceUrl || null,
      data.legalBasis || null,
      data.notes || null,
      data.metadata ? JSON.stringify(data.metadata) : null,
      data.createdBy || null
    ]
  );
  return Number(result.insertId);
}

export function findFormat(id, connection = pool) {
  return connection.execute(
    `SELECT ${FORMAT_SELECT} ${FORMAT_JOINS} WHERE af.id = ? LIMIT 1`,
    [id]
  ).then(([rows]) => rows[0] || null);
}
