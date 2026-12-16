import { Database } from './sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Env } from '../src/env';
import app from '../src/index';

function runMigrations(db: Database): void {
  const migrationDir = join(import.meta.dirname, '..', 'migrations');
  const migrationNames = readdirSync(migrationDir)
    .filter(name => name.endsWith('.sql') && !name.includes('seed'))
    .sort();

  for (const name of migrationNames) {
    db.exec(readFileSync(join(migrationDir, name), 'utf8'));
  }
}

function createSqliteD1(db: Database): D1Database {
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

function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    DB: createSqliteD1(db),
  };
}

export const LARA = 3;
export const BENNY = 2;
export const CARA = 4;
export const MILO = 5;

/** Two landlords, two boarders, an application linking Benny to Lara, and a spare landlord pool. */
function seedMessagingData(db: Database): void {
  db.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status)
    VALUES
      (1, 'Ada', 'Admin', 'admin@example.com', 'admin', 1, 1, 'active'),
      (2, 'Benny', 'Boarder', 'benny@example.com', 'boarder', 1, 1, 'active'),
      (3, 'Lara', 'Landlord', 'lara@example.com', 'landlord', 1, 1, 'active'),
      (4, 'Cara', 'Boarder', 'cara@example.com', 'boarder', 1, 1, 'active'),
      (5, 'Milo', 'Landlord', 'milo@example.com', 'landlord', 1, 1, 'active'),
      (6, 'Nina', 'Landlord', 'nina@example.com', 'landlord', 1, 1, 'active'),
      (7, 'Omar', 'Landlord', 'omar@example.com', 'landlord', 1, 1, 'active'),
      (8, 'Pia', 'Landlord', 'pia@example.com', 'landlord', 1, 1, 'active'),
      (9, 'Quincy', 'Landlord', 'quincy@example.com', 'landlord', 1, 1, 'active');

    INSERT INTO properties (id, landlord_id, title, price, listing_moderation_status, status)
    VALUES
      (10, ${LARA}, 'Lara Boarding House', 4500, 'published', 'available'),
      (11, ${MILO}, 'Milo Boarding House', 5200, 'published', 'available'),
      (12, ${LARA}, 'Lara Annex', 3800, 'published', 'available');

    INSERT INTO rooms (id, property_id, landlord_id, title, price, status)
    VALUES (100, 10, ${LARA}, 'Room A', 4500, 'available');

    INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status)
    VALUES (200, ${BENNY}, ${LARA}, 100, 'I want this room.', 'pending');
  `);
}

function jsonHeaders(userId: number): HeadersInit {
  return { 'X-User-ID': String(userId), 'Content-Type': 'application/json' };
}

export async function post(path: string, userId: number, body?: unknown): Promise<Response> {
  return app.request(
    `http://localhost${path}`,
    {
      method: 'POST',
      headers: jsonHeaders(userId),
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    activeEnv
  );
}

export async function get(path: string, userId: number): Promise<Response> {
  return app.request(`http://localhost${path}`, { headers: jsonHeaders(userId) }, activeEnv);
}

export async function del(path: string, userId: number): Promise<Response> {
  return app.request(
    `http://localhost${path}`,
    { method: 'DELETE', headers: jsonHeaders(userId) },
    activeEnv
  );
}

let activeEnv: Env;

export function setup(): Database {
  const sqlite = new Database(':memory:');
  runMigrations(sqlite);
  seedMessagingData(sqlite);
  activeEnv = createEnv(sqlite);

  return sqlite;
}

/** Benny opens the inquiry thread with Lara about listing 10. */
export async function openInquiry(): Promise<number> {
  const response = await post('/api/messages/threads', BENNY, {
    counterpart_id: LARA,
    property_id: 10,
  });
  const body = (await response.json()) as { data: { thread: { id: number } } };

  return body.data.thread.id;
}
