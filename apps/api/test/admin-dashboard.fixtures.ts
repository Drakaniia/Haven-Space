import { Database } from './sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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

export function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    DB: createSqliteD1(db),
  };
}

export function seedAdminDashboardData(db: Database): void {
  db.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status, created_at)
    VALUES
      (1, 'Ada', 'Admin', 'admin@example.com', 'admin', 1, 1, 'active', '2026-05-01 08:00:00'),
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'boarder', 1, 1, 'active', '2026-05-02 08:00:00'),
      (3, 'Lara', 'Landlord', 'landlord@example.com', 'landlord', 0, 1, 'pending_verification', '2026-05-03 08:00:00');

    INSERT INTO properties (id, landlord_id, title, price, listing_moderation_status, status, created_at)
    VALUES
      (10, 3, 'Pending House', 4500, 'pending_review', 'available', '2026-05-04 08:00:00'),
      (11, 3, 'Published House', 6500, 'published', 'available', '2026-05-05 08:00:00');

    INSERT INTO rooms (id, property_id, landlord_id, title, price, status, created_at)
    VALUES
      (100, 10, 3, 'Pending Room', 4500, 'available', '2026-05-06 08:00:00'),
      (101, 11, 3, 'Published Room', 6500, 'available', '2026-05-07 08:00:00');

    INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status, created_at)
    VALUES
      (200, 2, 3, 100, 'I want this room.', 'pending', '2026-05-08 08:00:00'),
      (201, 2, 3, 101, 'I want this other room.', 'approved', '2026-05-09 08:00:00');

    UPDATE platform_settings
    SET setting_value = '7.50'
    WHERE setting_key = 'platform_fee_percent';
  `);
}

export function adminHeaders(): HeadersInit {
  return {
    'X-User-ID': '1',
    'Content-Type': 'application/json',
  };
}
