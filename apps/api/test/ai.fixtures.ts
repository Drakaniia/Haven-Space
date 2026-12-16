import type { Database } from '../src/db';
import type { Env } from '../src/env';
import app from '../src/index';

export { createTestDb } from './pg';

export function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173,http://localhost:8788',
    JWT_SECRET: 'test-secret',
    GEMINI_API_KEY: 'test-gemini-key',
    TEST_DB: db,
  };
}

export function postChat(
  env: Env,
  opts: { message?: string; cookie?: string; userId?: number; stream?: boolean } = {}
): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  if (opts.cookie) headers.Cookie = `ai_usage=${opts.cookie}`;
  if (opts.userId) headers['X-User-ID'] = String(opts.userId);

  return app.request(
    'http://localhost/api/ai/chat',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: opts.message ?? 'Hello', stream: opts.stream ?? false }),
    },
    env
  );
}
