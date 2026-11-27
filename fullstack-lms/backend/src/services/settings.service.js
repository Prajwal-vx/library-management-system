import { pool } from '../db/pool.js';

export async function getSettings(connection = pool) {
  const [rows] = await connection.execute('SELECT setting_key, setting_value FROM settings');
  return rows.reduce((acc, row) => {
    acc[row.setting_key] = row.setting_value;
    return acc;
  }, {});
}

export async function getNumberSetting(key, fallback, connection = pool) {
  const settings = await getSettings(connection);
  const value = Number(settings[key]);
  return Number.isFinite(value) ? value : fallback;
}
