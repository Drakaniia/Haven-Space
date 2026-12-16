import type { PGlite } from '@electric-sql/pglite';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import { createTestDb, type TestDbContext } from './pg';

export function createBoardersEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };
}

export async function createBoardersTestDb(): Promise<TestDbContext & { env: Env }> {
  const ctx = await createTestDb();
  await seedBoardersBase(ctx.pg);
  return { ...ctx, env: createBoardersEnv(ctx.db) };
}

async function seedBoardersBase(pg: PGlite): Promise<void> {
  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status)
    VALUES
      (3, 'Lara', 'Landlord', 'lara@example.com', 'landlord', true, true, 'active'),
      (7, 'Bea', 'Santos', 'bea@example.com', 'boarder', true, true, 'active');

    INSERT INTO properties (id, landlord_id, title, price, status, listing_moderation_status, late_fee_grace_days)
    VALUES (10, 3, 'Pine House', 4500, 'available', 'published', 3);

    INSERT INTO rooms (id, property_id, landlord_id, title, room_number, room_type, description, price, deposit, status, capacity)
    VALUES (11, 10, 3, 'Room 1', 'Room 1', 'single', '', 4500, 1000, 'available', 1);
  `);
}

export async function seedAcceptedBoarder(
  pg: PGlite,
  options: {
    applicationId?: number;
    boarderId?: number;
    leaveRequestStatus?: string;
    intendedLeaveDate?: string | null;
    createdAt?: string;
  } = {}
): Promise<void> {
  const {
    applicationId = 20,
    boarderId = 7,
    leaveRequestStatus = 'none',
    intendedLeaveDate = null,
    createdAt = '2026-05-01 09:00:00+00',
  } = options;

  await pg.query(
    `
      INSERT INTO applications (
        id, boarder_id, landlord_id, room_id, message, status,
        leave_request_status, intended_leave_date, created_at
      )
      VALUES ($1, $2, 3, 11, 'I am interested.', 'accepted', $3, $4, $5)
    `,
    [applicationId, boarderId, leaveRequestStatus, intendedLeaveDate, createdAt]
  );
}
