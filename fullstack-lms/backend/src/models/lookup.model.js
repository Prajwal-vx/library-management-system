import { pool, query, queryOne } from '../db/pool.js';
import { notFound } from '../utils/errors.js';

const LOOKUPS = {
  categories: { table: 'categories', fields: ['name'] },
  publishers: { table: 'publishers', fields: ['name'] },
  shelves: { table: 'shelves', fields: ['name', 'code'] }
};

function configFor(type) {
  const config = LOOKUPS[type];
  if (!config) throw notFound('Unknown lookup type');
  return config;
}

export function listLookup(type) {
  const { table } = configFor(type);
  return query(`SELECT id, ${type === 'shelves' ? 'name, code' : 'name'}, created_at FROM ${table} ORDER BY name`);
}

export async function createLookup(type, data) {
  const { table, fields } = configFor(type);
  const values = fields.map((field) => data[field] ?? null);
  const [result] = await pool.execute(
    `INSERT INTO ${table} (${fields.join(', ')}) VALUES (${fields.map(() => '?').join(', ')})`,
    values
  );
  return queryOne(`SELECT id, ${type === 'shelves' ? 'name, code' : 'name'}, created_at FROM ${table} WHERE id = ?`, [result.insertId]);
}
