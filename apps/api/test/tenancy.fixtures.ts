import type { PGlite } from '@electric-sql/pglite';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import { createTestDb } from './pg';

export interface TenancyFixture {
  pg: PGlite;
  db: Database;
  env: Env;
  close: () => Promise<void>;
}

export async function setupTenancyFixture(): Promise<TenancyFixture> {
  const { pg, db, close } = await createTestDb();

  await pg.exec(`
    INSERT INTO users (
      id,
      first_name,
      last_name,
      email,
      password_hash,
      role,
      is_verified,
      email_verified,
      account_status,
      boarder_status,
      phone_number,
      avatar_url,
      created_at
    )
    VALUES
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'hash', 'boarder', true, true, 'active', 'accepted', '09171234567', NULL, '2026-05-02 08:00:00+00'),
      (3, 'Lara', 'Landlord', 'landlord@example.com', 'hash', 'landlord', true, true, 'active', NULL, '09170000000', NULL, '2026-05-03 08:00:00+00');

    INSERT INTO addresses (id, address_line_1, city, province, latitude, longitude)
    VALUES (5, '100 Flow Street', 'Manila', 'Metro Manila', 14.5995, 120.9842);

    INSERT INTO properties (
      id,
      landlord_id,
      address_id,
      title,
      price,
      deposit,
      house_rules,
      listing_moderation_status,
      status
    )
    VALUES (10, 3, 5, 'Accepted House', 6500, 1500, '["No loud music"]'::jsonb, 'published', 'available');

    INSERT INTO rooms (id, property_id, landlord_id, room_number, title, price, deposit, status)
    VALUES (100, 10, 3, 'A1', 'Accepted Room', 6500, 1500, 'occupied');

    INSERT INTO applications (
      id,
      boarder_id,
      landlord_id,
      room_id,
      message,
      status,
      created_at
    )
    VALUES (200, 2, 3, 100, 'I want this room.', 'confirmed', '2026-05-01 08:00:00+00');

    INSERT INTO payments (id, boarder_id, landlord_id, room_id, property_id, application_id, amount, due_date, status)
    VALUES
      (300, 2, 3, 100, 10, 200, 6500, '2026-06-01', 'pending'),
      (301, 2, 3, 100, 10, 200, 6500, '2026-05-01', 'paid');

    SELECT setval(pg_get_serial_sequence('users', 'id'), 10);
    SELECT setval(pg_get_serial_sequence('addresses', 'id'), 10);
    SELECT setval(pg_get_serial_sequence('properties', 'id'), 20);
    SELECT setval(pg_get_serial_sequence('rooms', 'id'), 200);
    SELECT setval(pg_get_serial_sequence('applications', 'id'), 300);
    SELECT setval(pg_get_serial_sequence('payments', 'id'), 400);
  `);

  const env: Env = {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };

  return { pg, db, env, close };
}
