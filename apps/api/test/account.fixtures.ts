import { hash } from 'bcryptjs';
import type { PGlite } from '@electric-sql/pglite';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import { createMemoryR2, type MemoryR2 } from './memory-r2';

export { createTestDb } from './pg';

export function createEnv(
  db: Database,
  publicR2: MemoryR2 = createMemoryR2(),
  privateR2: MemoryR2 = createMemoryR2()
): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
    PUBLIC_FILES: publicR2.bucket,
    PRIVATE_FILES: privateR2.bucket,
  };
}

export async function seedAccountData(pg: PGlite): Promise<void> {
  const boarderHash = await hash('OldPass123', 10);
  const landlordHash = await hash('LandlordPass123', 10);

  await pg.query(
    `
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
        (2, 'Benny', 'Boarder', 'boarder@example.com', $1, 'boarder', true, true, 'active', 'new', '09171234567', NULL, '2026-05-02 08:00:00+00'),
        (3, 'Lara', 'Landlord', 'landlord@example.com', $2, 'landlord', true, true, 'active', NULL, NULL, NULL, '2026-05-03 08:00:00+00')
    `,
    [boarderHash, landlordHash]
  );

  await pg.exec(`
    INSERT INTO addresses (id, address_line_1, city, province, latitude, longitude)
    VALUES (5, '100 Flow Street', 'Manila', 'Metro Manila', 14.5995, 120.9842);

    INSERT INTO properties (id, landlord_id, address_id, title, price, listing_moderation_status, status)
    VALUES (10, 3, 5, 'Accepted House', 6500, 'published', 'available');

    INSERT INTO rooms (id, property_id, landlord_id, title, price, status)
    VALUES (100, 10, 3, 'Accepted Room', 6500, 'available');

    INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status)
    VALUES (200, 2, 3, 100, 'I want this room.', 'accepted');
  `);
}
