import { withTransaction } from '../db/pool.js';
import * as preferenceModel from '../models/preference.model.js';

const DEFAULT_PREFERENCES = { theme: 'light', language: 'en' };

const toPreferences = (row) => ({
  theme: row?.theme || DEFAULT_PREFERENCES.theme,
  language: row?.language || DEFAULT_PREFERENCES.language
});

export async function getPreferences(userId) {
  return toPreferences(await preferenceModel.find(userId));
}

export function savePreferences(userId, theme, language) {
  return withTransaction(async (connection) =>
    toPreferences(await preferenceModel.upsert(connection, userId, theme, language))
  );
}
