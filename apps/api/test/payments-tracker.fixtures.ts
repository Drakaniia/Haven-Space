import { expect } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Env } from '../src/env';
import app from '../src/index';
import { addMonthsClamped } from '../src/features/payments/repositories/helpers';

/**
 * The monthly boarder tracker (spec `payments-tracker-redesign`).
 *
 * Covers the money rules the brief calls out — first due date from the move-in
 * day (R3), re-anchor on the payment date (R4), the manual edit (R5), the
 * grace/late-fee policy (R6–R9) — plus the tracker's row shape, filters, history
 * and export.
 */

function runMigrations(db: Database): void {
  const migrationDir = join(import.meta.dir, '..', 'migrations');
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

/** One confirmed tenancy (boarder 2 → landlord 3, room 100 in property 10) plus a rival landlord. */
function seed(db: Database): void {
  db.exec(`
    INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified, account_status, boarder_status, created_at)
    VALUES
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'hash', 'boarder', 1, 1, 'active', 'confirmed', '2026-01-15 08:00:00'),
      (3, 'Lara', 'Landlord', 'landlord@example.com', 'hash', 'landlord', 1, 1, 'active', NULL, '2026-01-02 08:00:00'),
      (4, 'Rival', 'Landlord', 'rival@example.com', 'hash', 'landlord', 1, 1, 'active', NULL, '2026-01-02 08:00:00');

    INSERT INTO addresses (id, address_line_1, city, province)
    VALUES (5, '100 Flow Street', 'Manila', 'Metro Manila'),
           (6, '200 Rival Road', 'Cebu', 'Cebu');

    INSERT INTO properties (id, landlord_id, address_id, title, price, deposit, listing_moderation_status, status, late_fee_amount, late_fee_grace_days)
    VALUES
      (10, 3, 5, 'Flow House', 6500, 1500, 'published', 'available', 500, 3),
      (11, 4, 6, 'Rival House', 5000, 1000, 'published', 'available', 500, 3);

    INSERT INTO rooms (id, property_id, landlord_id, room_number, title, price, deposit, capacity, occupied, status)
    VALUES
      (100, 10, 3, 'A1', 'Flow Room', 6500, 1500, 4, 2, 'occupied'),
      (101, 11, 4, 'B1', 'Rival Room', 5000, 1000, 1, 1, 'occupied');

    INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status, advance_amount, created_at, confirmed_at)
    VALUES (200, 2, 3, 100, 'Me please.', 'confirmed', 0, '2026-01-15 08:00:00', '2026-01-15 08:00:00');
  `);
}

export function setup(): { sqlite: Database; env: Env } {
  const sqlite = new Database(':memory:');
  runMigrations(sqlite);
  seed(sqlite);

  return { sqlite, env: createEnv(sqlite) };
}

interface InsertRentInput {
  dueDate: string;
  amount?: number;
  status?: string;
  key?: string | null;
  applicationId?: number;
}

export function insertCharge(sqlite: Database, input: InsertRentInput): number {
  const applicationId = input.applicationId ?? 200;
  const statement = sqlite
    .prepare(
      `
        INSERT INTO payments (
          boarder_id, landlord_id, room_id, property_id, application_id, charge_type,
          description, amount, due_date, period_start, period_end, status, generation_key,
          created_at, updated_at
        )
        VALUES (2, 3, 100, 10, ?, 'rent', ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `
    )
    .run(
      applicationId,
      `Monthly rent — ${input.dueDate}`,
      input.amount ?? 6500,
      input.dueDate,
      input.dueDate,
      addMonthsClamped(input.dueDate, 1),
      input.status ?? 'pending',
      input.key === undefined ? `rent:${applicationId}:${input.dueDate}` : input.key
    );

  return Number(statement.lastInsertRowid ?? 0);
}

export function insertUtility(sqlite: Database, dueDate: string, amount: number): number {
  const statement = sqlite
    .prepare(
      `
        INSERT INTO payments (
          boarder_id, landlord_id, room_id, property_id, application_id, charge_type,
          description, amount, due_date, status, created_at, updated_at
        )
        VALUES (2, 3, 100, 10, 200, 'utility', 'Electricity', ?, ?, 'pending', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `
    )
    .run(amount, dueDate);

  return Number(statement.lastInsertRowid ?? 0);
}

export function insertSubmission(
  sqlite: Database,
  chargeId: number,
  input: { status?: string; amount?: number; createdAt?: string } = {}
): number {
  const statement = sqlite
    .prepare(
      `
        INSERT INTO payment_submissions (
          payment_id, submitted_by, amount, payment_method, reference_number, proof_url,
          status, created_at, updated_at
        )
        VALUES (?, 2, ?, 'gcash', '8842', 'https://example.com/proof.png', ?, ?, ?)
      `
    )
    .run(
      chargeId,
      input.amount ?? 6500,
      input.status ?? 'pending',
      input.createdAt ?? '2026-10-08 02:42:00',
      input.createdAt ?? '2026-10-08 02:42:00'
    );

  return Number(statement.lastInsertRowid ?? 0);
}

export async function tracker(
  env: Env,
  query = ''
): Promise<{
  rows: Array<Record<string, unknown>>;
  summary: Record<string, number>;
  counts: { rows: number; needs_review: number };
}> {
  const response = await app.request(
    `http://localhost/api/landlord/payments/tracker${query}`,
    { headers: { 'X-User-ID': '3' } },
    env
  );

  expect(response.status).toBe(200);
  const body = (await response.json()) as { data: never };

  return body.data;
}
