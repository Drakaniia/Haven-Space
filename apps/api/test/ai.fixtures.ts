import { Database } from './sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import app from '../src/index';
import type { Env } from '../src/env';

export function runMigrations(db: Database): void {
  const migrationDir = join(import.meta.dirname, '..', 'migrations');
  const migrationNames = readdirSync(migrationDir)
    // Skip seed migrations (demo data) — tests build their own fixtures.
    .filter(name => name.endsWith('.sql') && !name.includes('seed'))
    .sort();

  for (const name of migrationNames) {
    db.exec(readFileSync(join(migrationDir, name), 'utf8'));
  }
}

export function createSqliteD1(db: Database): D1Database {
  return {
    prepare: (sql: string) =>
      ({
        bind: (...values: unknown[]) => {
          const statement = db.prepare(sql);

          return {
            first: async <T>() => (statement.get(...values) ?? null) as T | null,
            all: async <T>() => ({ results: statement.all(...values) as T[] }),
            run: async () => {
              const result = statement.run(...values);

              return {
                success: true,
                meta: {
                  last_row_id: Number(result.lastInsertRowid ?? 0),
                  changes: Number(result.changes ?? 0),
                },
                results: [],
              };
            },
          };
        },
      } as unknown as D1PreparedStatement),
  } as unknown as D1Database;
}

export function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173,http://localhost:8788',
    JWT_SECRET: 'test-secret',
    GEMINI_API_KEY: 'test-gemini-key',
    DB: createSqliteD1(db),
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
