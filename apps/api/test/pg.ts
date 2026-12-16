import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';

import { schema, type Database } from '../src/db';

const DRIZZLE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'drizzle');

let baselineDumpPromise: Promise<Blob | File> | null = null;

function readMigrationSql(): string[] {
  return readdirSync(DRIZZLE_DIR)
    .filter(name => name.endsWith('.sql'))
    .sort()
    .map(name => readFileSync(join(DRIZZLE_DIR, name), 'utf8'));
}

async function getBaselineDump(): Promise<Blob | File> {
  if (!baselineDumpPromise) {
    baselineDumpPromise = (async () => {
      const pg = new PGlite();
      await pg.waitReady;
      for (const sqlText of readMigrationSql()) {
        await pg.exec(sqlText);
      }
      const dump = await pg.dumpDataDir('none');
      await pg.close();
      return dump;
    })();
  }
  return baselineDumpPromise;
}

export interface TestDbContext {
  pg: PGlite;
  db: Database;
  close: () => Promise<void>;
}

/** Create an isolated in-memory Postgres (PGlite) database with all Drizzle migrations applied. */
export async function createTestDb(): Promise<TestDbContext> {
  const dump = await getBaselineDump();
  const pg = new PGlite({ loadDataDir: dump });
  await pg.waitReady;
  const db = drizzle(pg, { schema }) as unknown as Database;

  return {
    pg,
    db,
    close: () => pg.close(),
  };
}
