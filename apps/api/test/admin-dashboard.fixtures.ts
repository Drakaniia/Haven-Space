import type { PGlite } from '@electric-sql/pglite';

import type { Database } from '../src/db';
import type { Env } from '../src/env';

export { createTestDb } from './pg';

export function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };
}

export async function seedAdminDashboardData(pg: PGlite): Promise<void> {
  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status, created_at)
    VALUES
      (1, 'Ada', 'Admin', 'admin@example.com', 'admin', true, true, 'active', '2026-05-01 08:00:00+00'),
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'boarder', true, true, 'active', '2026-05-02 08:00:00+00'),
      (3, 'Lara', 'Landlord', 'landlord@example.com', 'landlord', false, true, 'pending_verification', '2026-05-03 08:00:00+00');

    INSERT INTO properties (id, landlord_id, title, price, listing_moderation_status, status, created_at)
    VALUES
      (10, 3, 'Pending House', 4500, 'pending_review', 'available', '2026-05-04 08:00:00+00'),
      (11, 3, 'Published House', 6500, 'published', 'available', '2026-05-05 08:00:00+00');

    INSERT INTO rooms (id, property_id, landlord_id, title, price, status, created_at)
    VALUES
      (100, 10, 3, 'Pending Room', 4500, 'available', '2026-05-06 08:00:00+00'),
      (101, 11, 3, 'Published Room', 6500, 'available', '2026-05-07 08:00:00+00');

    INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status, created_at)
    VALUES
      (200, 2, 3, 100, 'I want this room.', 'pending', '2026-05-08 08:00:00+00'),
      (201, 2, 3, 101, 'I want this other room.', 'approved', '2026-05-09 08:00:00+00');

    INSERT INTO platform_settings (setting_key, setting_value)
    VALUES ('platform_fee_percent', '7.50')
    ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value;
  `);
}

export function adminHeaders(): HeadersInit {
  return {
    'X-User-ID': '1',
    'Content-Type': 'application/json',
  };
}
