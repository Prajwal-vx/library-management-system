import { readFileSync } from 'node:fs';

// Vite does not fail on unresolved identifiers used as component values, so
// validate that every navigation icon is imported before producing a build.
const source = readFileSync(new URL('../src/config/navigation.js', import.meta.url), 'utf8');
const imported = new Set();
for (const match of source.matchAll(/import\s*\{([^}]+)\}\s*from/g)) {
  for (const entry of match[1].split(',')) {
    const name = entry.trim().split(/\s+as\s+/).pop().trim();
    if (name) imported.add(name);
  }
}
const used = new Set();
for (const match of source.matchAll(/icon:\s*([A-Za-z_$][\w$]*)/g)) used.add(match[1]);
const missing = [...used].filter((name) => !imported.has(name));
if (missing.length) {
  console.error(`Navigation icons are not imported: ${missing.join(', ')}`);
  process.exit(1);
}
console.log(`Navigation icon references verified (${used.size} icons).`);
