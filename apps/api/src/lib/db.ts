import type { Database } from '../db';
import type { Env } from '../env';
import { HttpError } from './http';

const requestDbMap = new WeakMap<Env, Database>();

export function attachRequestDb(env: Env, db: Database): void {
  requestDbMap.set(env, db);
}

export function detachRequestDb(env: Env): void {
  requestDbMap.delete(env);
}

export function requireDb(env: Env): Database {
  if (env.TEST_DB) {
    return env.TEST_DB;
  }

  const attached = requestDbMap.get(env);
  if (attached) {
    return attached;
  }

  throw new HttpError(500, 'Database binding is not configured', {
    code: 'database_not_configured',
  });
}
