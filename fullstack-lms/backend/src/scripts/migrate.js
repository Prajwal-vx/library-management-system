import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { env } from '../config/env.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../../../db/migrations');

async function main() {
  const connection = await mysql.createConnection({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    database: env.db.database,
    timezone: env.db.timezone,
    multipleStatements: true
  });

  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name VARCHAR(190) NOT NULL PRIMARY KEY,
        checksum VARCHAR(64) NOT NULL,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [appliedRows] = await connection.execute('SELECT name, checksum FROM schema_migrations');
    const applied = new Map(appliedRows.map((row) => [row.name, row.checksum]));
    const files = (await readdir(migrationsDir))
      .filter((file) => file.endsWith('.sql'))
      .sort();

    let count = 0;
    for (const file of files) {
      const filePath = path.join(migrationsDir, file);
      const sql = await readFile(filePath, 'utf8');
      const checksum = createHash(sql);
      if (applied.get(file) === checksum) {
        console.log(`skip ${file} (already applied)`);
        continue;
      }
      if (applied.has(file)) {
        throw new Error(`Migration ${file} changed after it was applied. Create a new migration instead.`);
      }

      console.log(`apply ${file}`);
      await connection.query(sql);
      await connection.execute(
        'INSERT INTO schema_migrations (name, checksum) VALUES (?, ?)',
        [file, checksum]
      );
      count += 1;
    }

    console.log(`Migrations complete. Applied ${count} file(s).`);
  } finally {
    await connection.end();
  }
}

function createHash(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

main().catch((error) => {
  console.error('Migration failed:', error.message);
  process.exitCode = 1;
});
