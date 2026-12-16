import { Database } from './sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Env } from '../src/env';
import app from '../src/index';

function runMigrations(db: Database): void {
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
    batch: async (statements: D1PreparedStatement[]) => {
      const results: D1Result[] = [];

      for (const statement of statements) {
        const result = await (
          statement as unknown as {
            run: () => Promise<D1Result>;
          }
        ).run();
        results.push(result);
      }

      return results;
    },
  } as unknown as D1Database;
}

function seedData(db: Database): void {
  db.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status, created_at)
    VALUES
      (1, 'Ada', 'Admin', 'admin@example.com', 'admin', 1, 1, 'active', '2026-05-01 08:00:00'),
      (2, 'Bea', 'Boarder', 'boarder@example.com', 'boarder', 1, 1, 'active', '2026-05-01 09:00:00'),
      (3, 'Lara', 'Landlord One', 'lara@example.com', 'landlord', 1, 1, 'active', '2026-05-02 08:00:00'),
      (4, 'Omar', 'Landlord Two', 'omar@example.com', 'landlord', 1, 1, 'active', '2026-05-03 08:00:00'),
      (5, 'Una', 'Unverified', 'una@example.com', 'landlord', 0, 0, 'pending_verification', '2026-05-04 08:00:00');

    INSERT INTO addresses (id, address_line_1, city, province, latitude, longitude)
    VALUES (5, '100 Flow Street', 'Manila', 'Metro Manila', 14.5995, 120.9842);

    INSERT INTO properties (id, landlord_id, address_id, title, price, listing_moderation_status, status, created_at)
    VALUES (10, 3, 5, 'Haven Space Boarding House', 6500, 'published', 'available', '2026-05-05 08:00:00');

    INSERT INTO rooms (id, property_id, landlord_id, title, price, status, created_at)
    VALUES
      (100, 10, 3, 'Room 101', 6500, 'available', '2026-05-06 08:00:00'),
      (101, 10, 4, 'Room 102', 6500, 'occupied', '2026-05-07 08:00:00');

    INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status, created_at)
    VALUES
      (200, 2, 4, 101, 'I want this room.', 'accepted', '2026-05-08 08:00:00'),
      (201, 2, 3, 100, 'Pending app.', 'pending', '2026-05-09 08:00:00');

    INSERT INTO payments (id, boarder_id, landlord_id, room_id, property_id, amount, due_date, status, created_at)
    VALUES
      (300, 2, 4, 101, 10, 6500, '2026-06-01', 'pending', '2026-05-10 08:00:00'),
      (301, 2, 3, 100, 10, 6500, '2026-06-01', 'paid', '2026-05-11 08:00:00');

    INSERT INTO announcements (id, landlord_id, title, description, publish_date, created_at)
    VALUES
      (400, 4, 'Notice', 'Landlord 2 notice', '2026-05-12', '2026-05-12 08:00:00'),
      (401, 3, 'Owner notice', 'Landlord 1 notice', '2026-05-13', '2026-05-13 08:00:00');

    INSERT INTO announcement_properties (announcement_id, property_id)
    VALUES
      (400, 10),
      (401, 10);
  `);
}

export function dbWithSeed(): Database {
  const sqlite = new Database(':memory:');
  runMigrations(sqlite);
  seedData(sqlite);
  return sqlite;
}

export function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    DB: createSqliteD1(db),
  };
}

export async function adminRequest(
  sqlite: Database,
  path: string,
  options: { method?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = { 'X-User-ID': '1' };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  return await app.request(
    `http://localhost${path}`,
    {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    },
    createEnv(sqlite)
  );
}

export async function landlordRequest(
  sqlite: Database,
  path: string,
  options: { method?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = { 'X-User-ID': '4' };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  return await app.request(
    `http://localhost${path}`,
    {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    },
    createEnv(sqlite)
  );
}
