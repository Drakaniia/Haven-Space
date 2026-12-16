import { Database } from './sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Env } from '../src/env';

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

export function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    DB: createSqliteD1(db),
  };
}

/** Migrate only through `maxName`, recreating a database that is behind the code. */
export function runMigrationsUpTo(db: Database, maxName: string): void {
  const migrationDir = join(import.meta.dirname, '..', 'migrations');
  const migrationNames = readdirSync(migrationDir)
    .filter(name => name.endsWith('.sql') && !name.includes('seed'))
    .sort();

  for (const name of migrationNames) {
    if (name > maxName) {
      break;
    }

    db.exec(readFileSync(join(migrationDir, name), 'utf8'));
  }
}

/**
 * One confirmed tenancy (boarder 2 → landlord 3, room 100 in property 10) plus a
 * second landlord (4) whose property must stay out of reach, an admin (5), and a
 * second boarder (7) who owns no charges.
 */
function seedPaymentsData(db: Database): void {
  db.exec(`
    INSERT INTO users (
      id, first_name, last_name, email, password_hash, role,
      is_verified, email_verified, account_status, boarder_status, created_at
    )
    VALUES
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'hash', 'boarder', 1, 1, 'active', 'confirmed', '2026-01-15 08:00:00'),
      (3, 'Lara', 'Landlord', 'landlord@example.com', 'hash', 'landlord', 1, 1, 'active', NULL, '2026-01-02 08:00:00'),
      (4, 'Rival', 'Landlord', 'rival@example.com', 'hash', 'landlord', 1, 1, 'active', NULL, '2026-01-02 08:00:00'),
      (5, 'Ada', 'Admin', 'admin@example.com', 'hash', 'admin', 1, 1, 'active', NULL, '2026-01-02 08:00:00'),
      (7, 'Other', 'Boarder', 'other@example.com', 'hash', 'boarder', 1, 1, 'active', 'new', '2026-01-02 08:00:00');

    INSERT INTO addresses (id, address_line_1, city, province)
    VALUES (5, '100 Flow Street', 'Manila', 'Metro Manila'),
           (6, '200 Rival Road', 'Cebu', 'Cebu');

    INSERT INTO properties (
      id, landlord_id, address_id, title, price, deposit, electricity_cost,
      listing_moderation_status, status
    )
    VALUES
      (10, 3, 5, 'Flow House', 6500, 1500, 800, 'published', 'available'),
      (11, 4, 6, 'Rival House', 5000, 1000, 0, 'published', 'available');

    INSERT INTO rooms (id, property_id, landlord_id, room_number, title, price, deposit, status)
    VALUES
      (100, 10, 3, 'A1', 'Flow Room', 6500, 1500, 'occupied'),
      (101, 11, 4, 'B1', 'Rival Room', 5000, 1000, 'occupied');

    INSERT INTO applications (
      id, boarder_id, landlord_id, room_id, message, status, advance_amount,
      created_at, confirmed_at
    )
    VALUES
      (200, 2, 3, 100, 'Me please.', 'confirmed', 6500, '2026-01-15 08:00:00', '2026-01-15 08:00:00'),
      (201, 7, 4, 101, 'Me too.', 'confirmed', 0, '2026-01-15 08:00:00', '2026-01-15 08:00:00');
  `);
}

export function setup(): { sqlite: Database; env: Env } {
  const sqlite = new Database(':memory:');
  runMigrations(sqlite);
  seedPaymentsData(sqlite);

  return { sqlite, env: createEnv(sqlite) };
}

export function chargeRow(sqlite: Database, chargeType: string, dueDate?: string) {
  const row = sqlite
    .prepare(
      dueDate
        ? `SELECT * FROM payments WHERE charge_type = ? AND due_date = ? ORDER BY id LIMIT 1`
        : `SELECT * FROM payments WHERE charge_type = ? ORDER BY id LIMIT 1`
    )
    .get(chargeType, ...(dueDate ? [dueDate] : [])) as {
    id: number;
    status: string;
    generation_key: string;
    due_date: string;
  } | null;

  return row ?? undefined;
}
