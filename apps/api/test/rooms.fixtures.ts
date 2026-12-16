import type { Database } from '../src/db';
import type { Env } from '../src/env';

export function createRoomsEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    TEST_DB: db,
  };
}
