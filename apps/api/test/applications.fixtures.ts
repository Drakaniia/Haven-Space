import type { PGlite } from '@electric-sql/pglite';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import { createTestDb } from './pg';

export interface ApplicationsFixture {
  pg: PGlite;
  db: Database;
  env: Env;
  close: () => Promise<void>;
  seedApplication: (overrides?: {
    id?: number;
    boarderId?: number;
    landlordId?: number;
    roomId?: number;
    message?: string;
    status?: string;
    deletedAt?: string | null;
  }) => Promise<number>;
}

export async function setupApplicationsFixture(): Promise<ApplicationsFixture> {
  const { pg, db, close } = await createTestDb();

  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status)
    VALUES
      (3, 'Ana', 'Reyes', 'ana@example.com', 'landlord', true, true, 'active'),
      (7, 'Bo', 'Arce', 'bo@example.com', 'boarder', true, false, 'active'),
      (97, 'Una', 'Unverified', 'unverified@example.com', 'landlord', false, true, 'active'),
      (98, 'Other', 'Landlord', 'other-landlord@example.com', 'landlord', true, true, 'active'),
      (99, 'Other', 'Boarder', 'other@example.com', 'boarder', true, true, 'active');

    INSERT INTO addresses (id, address_line_1, city, province, latitude, longitude)
    VALUES (10, '123 Mabini St', 'Manila', 'Metro Manila', 14.5995, 120.9842);

    INSERT INTO properties (id, landlord_id, address_id, title, description, price, listing_moderation_status, status)
    VALUES (10, 3, 10, 'Pine House', 'Near campus', 5000, 'published', 'available');

    INSERT INTO rooms (id, property_id, landlord_id, title, price, capacity, occupied, status)
    VALUES (100, 10, 3, 'Single Room', 5000, 1, 0, 'available');

    SELECT setval(pg_get_serial_sequence('users', 'id'), 100);
    SELECT setval(pg_get_serial_sequence('addresses', 'id'), 100);
    SELECT setval(pg_get_serial_sequence('properties', 'id'), 100);
    SELECT setval(pg_get_serial_sequence('rooms', 'id'), 200);
    SELECT setval(pg_get_serial_sequence('applications', 'id'), 100);
  `);

  const env: Env = {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };

  async function seedApplication(overrides?: {
    id?: number;
    boarderId?: number;
    landlordId?: number;
    roomId?: number;
    message?: string;
    status?: string;
    deletedAt?: string | null;
  }): Promise<number> {
    const id = overrides?.id ?? 20;
    const boarderId = overrides?.boarderId ?? 7;
    const landlordId = overrides?.landlordId ?? 3;
    const roomId = overrides?.roomId ?? 100;
    const message = overrides?.message ?? 'I am interested.';
    const status = overrides?.status ?? 'pending';
    const deletedAt = overrides?.deletedAt ?? null;

    await pg.query(
      `
        INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status, deleted_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [id, boarderId, landlordId, roomId, message, status, deletedAt]
    );

    return id;
  }

  return { pg, db, env, close, seedApplication };
}
