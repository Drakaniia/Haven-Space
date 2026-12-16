#!/usr/bin/env node
/**
 * Guards the Drizzle Postgres migration chain (`apps/api/drizzle/`) before it
 * reaches a database.
 *
 * Checks:
 *   - `meta/_journal.json` exists and parses cleanly
 *   - every journal entry's `.sql` file exists and is non-empty
 *   - every `.sql` file in `apps/api/drizzle/` is registered in `meta/_journal.json`
 *   - migration indices are contiguous 0..N-1 with no gaps
 *
 * Usage:
 *   node scripts/tools/check-migrations.mjs [dir]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const DIR = process.argv[2] ?? join(ROOT, 'apps', 'api', 'drizzle');
const JOURNAL_PATH = join(DIR, 'meta', '_journal.json');

const errors = [];

if (!existsSync(JOURNAL_PATH)) {
  errors.push(`Missing Drizzle migration journal at ${JOURNAL_PATH}`);
} else {
  const journal = JSON.parse(readFileSync(JOURNAL_PATH, 'utf8'));
  const entries = Array.isArray(journal.entries) ? journal.entries : [];

  if (entries.length === 0) {
    errors.push('Drizzle journal has no migration entries');
  }

  const journalTags = new Set();
  entries.forEach((entry, idx) => {
    if (entry.idx !== idx) {
      errors.push(`Journal entry "${entry.tag}" has idx ${entry.idx}, expected ${idx}`);
    }
    journalTags.add(`${entry.tag}.sql`);
    const sqlPath = join(DIR, `${entry.tag}.sql`);
    if (!existsSync(sqlPath)) {
      errors.push(`Journal entry "${entry.tag}" is missing SQL file ${sqlPath}`);
    } else if (readFileSync(sqlPath, 'utf8').trim() === '') {
      errors.push(`${entry.tag}.sql is empty`);
    }
  });

  const sqlFiles = readdirSync(DIR)
    .filter(name => name.endsWith('.sql'))
    .sort();

  for (const file of sqlFiles) {
    if (!journalTags.has(file)) {
      errors.push(`${file} is not registered in meta/_journal.json`);
    }
  }
}

if (errors.length > 0) {
  console.error('Migration check failed:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(`Drizzle Postgres migration check passed (${DIR}).`);
