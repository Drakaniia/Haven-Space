import { AsyncLocalStorage } from 'node:async_hooks';

import type { Database } from '../db';
import type { Env } from '../env';
import { HttpError } from './http';

// Scoped per request: Workers share one `env` object across concurrent requests in an
// isolate, so the request's DB handle cannot be keyed on `env`.
const requestDb = new AsyncLocalStorage<Database>();

export function runWithDb<T>(db: Database, fn: () => Promise<T>): Promise<T> {
  return requestDb.run(db, fn);
}

export function requireDb(env: Env): Database {
  if (env.TEST_DB) {
    return env.TEST_DB;
  }

  const scoped = requestDb.getStore();
  if (scoped) {
    return scoped;
  }

  throw new HttpError(500, 'Database binding is not configured', {
    code: 'database_not_configured',
  });
}
