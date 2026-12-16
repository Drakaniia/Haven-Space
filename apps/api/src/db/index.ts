import type { PgDatabase } from 'drizzle-orm/pg-core';
import { drizzle, type NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import * as schema from './schema';

export { schema };
export * from './schema';

export type Database = PgDatabase<NodePgQueryResultHKT, typeof schema>;

export function createHyperdriveDb(connectionString: string): {
  db: Database;
  close: () => Promise<void>;
} {
  // Hyperdrive pools connections at the edge; a small per-request pg Pool handles
  // parallel Promise.all queries and explicit transactions cleanly.
  const pool = new Pool({
    connectionString,
    max: 5,
  });

  const db = drizzle(pool, { schema }) as unknown as Database;

  return {
    db,
    close: () => pool.end(),
  };
}

/** Extract Postgres SQLSTATE code from a raw pg/PGlite error or DrizzleQueryError.cause. */
export function pgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }

  const direct = (error as { code?: unknown }).code;
  if (typeof direct === 'string') {
    return direct;
  }

  const cause = (error as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === 'string') {
      return causeCode;
    }
  }

  return undefined;
}
