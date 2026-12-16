import type { PGlite } from '@electric-sql/pglite';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import { createTestDb } from './pg';

export function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };
}

async function seedPaymentsData(pg: PGlite): Promise<void> {
  await pg.exec(`
    INSERT INTO users (
      id, first_name, last_name, email, password_hash, role,
      is_verified, email_verified, account_status, boarder_status, created_at
    )
    VALUES
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'hash', 'boarder', true, true, 'active', 'confirmed', '2026-01-15 08:00:00+00'),
      (3, 'Lara', 'Landlord', 'landlord@example.com', 'hash', 'landlord', true, true, 'active', NULL, '2026-01-02 08:00:00+00'),
      (4, 'Rival', 'Landlord', 'rival@example.com', 'hash', 'landlord', true, true, 'active', NULL, '2026-01-02 08:00:00+00'),
      (5, 'Ada', 'Admin', 'admin@example.com', 'hash', 'admin', true, true, 'active', NULL, '2026-01-02 08:00:00+00'),
      (7, 'Other', 'Boarder', 'other@example.com', 'hash', 'boarder', true, true, 'active', 'new', '2026-01-02 08:00:00+00');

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
      (200, 2, 3, 100, 'Me please.', 'confirmed', 6500, '2026-01-15 08:00:00+00', '2026-01-15 08:00:00+00'),
      (201, 7, 4, 101, 'Me too.', 'confirmed', 0, '2026-01-15 08:00:00+00', '2026-01-15 08:00:00+00');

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
  await seedPaymentsData(pg);

  return { pg, db, env: createEnv(db), close };
}

export async function chargeRow(pg: PGlite, chargeType: string, dueDate?: string) {
  const res = dueDate
    ? await pg.query<{
        id: number;
        status: string;
        generation_key: string;
        due_date: string;
      }>(
        `SELECT id, status, generation_key, due_date FROM payments WHERE charge_type = $1 AND due_date = $2 ORDER BY id LIMIT 1`,
        [chargeType, dueDate]
      )
    : await pg.query<{
        id: number;
        status: string;
        generation_key: string;
        due_date: string;
      }>(
        `SELECT id, status, generation_key, due_date FROM payments WHERE charge_type = $1 ORDER BY id LIMIT 1`,
        [chargeType]
      );

  return res.rows[0];
}
