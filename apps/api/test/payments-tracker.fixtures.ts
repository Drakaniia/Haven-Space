import type { PGlite } from '@electric-sql/pglite';
import { expect } from 'vitest';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import app from '../src/index';
import { addMonthsClamped } from '../src/features/payments/repositories/helpers';
import { createTestDb } from './pg';

function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };
}

async function seed(pg: PGlite): Promise<void> {
  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified, account_status, boarder_status, created_at)
    VALUES
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'hash', 'boarder', true, true, 'active', 'confirmed', '2026-01-15 08:00:00+00'),
      (3, 'Lara', 'Landlord', 'landlord@example.com', 'hash', 'landlord', true, true, 'active', NULL, '2026-01-02 08:00:00+00'),
      (4, 'Rival', 'Landlord', 'rival@example.com', 'hash', 'landlord', true, true, 'active', NULL, '2026-01-02 08:00:00+00');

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
    VALUES (200, 2, 3, 100, 'Me please.', 'confirmed', 0, '2026-01-15 08:00:00+00', '2026-01-15 08:00:00+00');

    SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT MAX(id) FROM users));
    SELECT setval(pg_get_serial_sequence('addresses', 'id'), (SELECT MAX(id) FROM addresses));
    SELECT setval(pg_get_serial_sequence('properties', 'id'), (SELECT MAX(id) FROM properties));
    SELECT setval(pg_get_serial_sequence('rooms', 'id'), (SELECT MAX(id) FROM rooms));
    SELECT setval(pg_get_serial_sequence('applications', 'id'), (SELECT MAX(id) FROM applications));
  `);
}

export async function setup(): Promise<{
  pg: PGlite;
  db: Database;
  env: Env;
  close: () => Promise<void>;
}> {
  const { pg, db, close } = await createTestDb();
  await seed(pg);

  return { pg, db, env: createEnv(db), close };
}

interface InsertRentInput {
  dueDate: string;
  amount?: number;
  status?: string;
  key?: string | null;
  applicationId?: number;
}

export async function insertCharge(pg: PGlite, input: InsertRentInput): Promise<number> {
  const applicationId = input.applicationId ?? 200;
  const res = await pg.query<{ id: number }>(
    `
      INSERT INTO payments (
        boarder_id, landlord_id, room_id, property_id, application_id, charge_type,
        description, amount, due_date, period_start, period_end, status, generation_key,
        created_at, updated_at
      )
      VALUES (2, 3, 100, 10, $1, 'rent', $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      RETURNING id
    `,
    [
      applicationId,
      `Monthly rent — ${input.dueDate}`,
      input.amount ?? 6500,
      input.dueDate,
      input.dueDate,
      addMonthsClamped(input.dueDate, 1),
      input.status ?? 'pending',
      input.key === undefined ? `rent:${applicationId}:${input.dueDate}` : input.key,
    ]
  );

  return Number(res.rows[0]?.id ?? 0);
}

export async function insertUtility(pg: PGlite, dueDate: string, amount: number): Promise<number> {
  const res = await pg.query<{ id: number }>(
    `
      INSERT INTO payments (
        boarder_id, landlord_id, room_id, property_id, application_id, charge_type,
        description, amount, due_date, status, created_at, updated_at
      )
      VALUES (2, 3, 100, 10, 200, 'utility', 'Electricity', $1, $2, 'pending', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      RETURNING id
    `,
    [amount, dueDate]
  );

  return Number(res.rows[0]?.id ?? 0);
}

export async function insertSubmission(
  pg: PGlite,
  chargeId: number,
  input: { status?: string; amount?: number; createdAt?: string } = {}
): Promise<number> {
  const createdAt = input.createdAt ?? '2026-10-08 02:42:00+00';
  const res = await pg.query<{ id: number }>(
    `
      INSERT INTO payment_submissions (
        payment_id, submitted_by, amount, payment_method, reference_number, proof_url,
        status, created_at, updated_at
      )
      VALUES ($1, 2, $2, 'gcash', '8842', 'https://example.com/proof.png', $3, $4, $5)
      RETURNING id
    `,
    [chargeId, input.amount ?? 6500, input.status ?? 'pending', createdAt, createdAt]
  );

  return Number(res.rows[0]?.id ?? 0);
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
