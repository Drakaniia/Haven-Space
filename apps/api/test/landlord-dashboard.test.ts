import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import app from '../src/index';
import { addDays, manilaToday } from '../src/features/payments/repositories/helpers';
import { createTestDb } from './pg';

function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };
}

async function seedUsers(pg: PGlite): Promise<void> {
  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status)
    VALUES
      (3, 'Lara', 'Landlord', 'lara@example.com', 'landlord', true, true, 'active'),
      (7, 'Bea', 'Boarder', 'boarder@example.com', 'boarder', true, true, 'active');
  `);
}

describe('landlord dashboard stats routes', () => {
  it('returns dashboard stats with the PHP response shape and alias', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);
      const todayIso = new Date().toISOString();
      await pg.exec(`
        INSERT INTO properties (id, landlord_id, title, price, status, listing_moderation_status, late_fee_grace_days)
        VALUES (10, 3, 'Pine House', 4500, 'available', 'published', 3);

        INSERT INTO rooms (id, property_id, landlord_id, title, price, status)
        VALUES
          (11, 10, 3, 'Room 1', 4500, 'occupied'),
          (12, 10, 3, 'Room 2', 4500, 'occupied'),
          (13, 10, 3, 'Room 3', 4500, 'occupied'),
          (14, 10, 3, 'Room 4', 4500, 'available');

        INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status)
        VALUES
          (20, 7, 3, 11, '', 'accepted'),
          (21, 7, 3, 12, '', 'confirmed');
      `);
      await pg.query(
        `
          INSERT INTO payments (
            id, application_id, boarder_id, landlord_id, room_id, property_id,
            amount, late_fee, due_date, paid_date, status, charge_type
          )
          VALUES (501, 20, 7, 3, 11, 10, 4500, 0, '2026-06-20', $1, 'paid', 'rent')
        `,
        [todayIso]
      );

      const response = await app.request(
        'http://localhost/api/landlord/dashboard-stats',
        { headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        data: {
          occupancy: {
            rate: 75,
            total_rooms: 4,
            occupied_rooms: 3,
            trend: 0,
          },
          revenue: {
            monthly: 4500,
            currency: 'PHP',
            trend: 0,
          },
          renewals: {
            upcoming_count: 2,
            period: 'This month',
          },
          payment_alerts: {
            due_soon: 0,
            due_today: 0,
            in_grace: 0,
            overdue: 0,
          },
        },
      });
    } finally {
      await close();
    }
  });

  it('returns zeroed dashboard stats when the landlord has no rooms', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);

      const response = await app.request(
        'http://localhost/api/landlord/dashboard-stats',
        { headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        data: {
          occupancy: {
            rate: 0,
            total_rooms: 0,
            occupied_rooms: 0,
            trend: 0,
          },
          revenue: {
            monthly: 0,
            currency: 'PHP',
            trend: 0,
          },
          renewals: {
            upcoming_count: 0,
            period: 'This month',
          },
          payment_alerts: {
            due_soon: 0,
            due_today: 0,
            in_grace: 0,
            overdue: 0,
          },
        },
      });
    } finally {
      await close();
    }
  });

  it('keeps the documented non-php dashboard stats alias', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);
      await pg.exec(`
        INSERT INTO properties (id, landlord_id, title, price, status, listing_moderation_status)
        VALUES (10, 3, 'Pine House', 4500, 'available', 'published');

        INSERT INTO rooms (id, property_id, landlord_id, title, price, status)
        VALUES
          (11, 10, 3, 'Room 1', 4500, 'occupied'),
          (12, 10, 3, 'Room 2', 4500, 'available'),
          (13, 10, 3, 'Room 3', 4500, 'available');
      `);

      const response = await app.request(
        'http://localhost/api/landlord/dashboard/stats',
        { headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as { data: { occupancy: { rate: number } } };
      expect(body.data.occupancy.rate).toBe(33.3);
    } finally {
      await close();
    }
  });

  it('counts the payment alerts in the tracker vocabulary (D32)', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);
      const today = manilaToday();
      await pg.exec(`
        INSERT INTO properties (id, landlord_id, title, price, status, listing_moderation_status, late_fee_grace_days)
        VALUES (10, 3, 'Pine House', 4500, 'available', 'published', 3);

        INSERT INTO rooms (id, property_id, landlord_id, title, price, status)
        VALUES
          (11, 10, 3, 'Room 1', 4500, 'occupied'),
          (12, 10, 3, 'Room 2', 4500, 'available');

        INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status)
        VALUES (20, 7, 3, 11, '', 'accepted');
      `);

      for (const [id, dueDate] of [
        [601, today],
        [602, addDays(today, -1)],
        [603, addDays(today, -10)],
        [604, addDays(today, 2)],
      ] as const) {
        await pg.query(
          `
            INSERT INTO payments (
              id, application_id, boarder_id, landlord_id, room_id, property_id,
              amount, late_fee, due_date, status, charge_type
            )
            VALUES ($1, 20, 7, 3, 11, 10, 1000, 0, $2, 'pending', 'rent')
          `,
          [id, dueDate]
        );
      }

      const response = await app.request(
        'http://localhost/api/landlord/dashboard-stats',
        { headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );

      expect(response.status).toBe(200);

      const body = (await response.json()) as {
        data: { payment_alerts: Record<string, number>; revenue: { monthly: number } };
      };

      expect(body.data.payment_alerts).toEqual({
        due_soon: 1,
        due_today: 1,
        in_grace: 1,
        overdue: 1,
      });
      expect(body.data.revenue.monthly).toBe(0);
    } finally {
      await close();
    }
  });

  it('requires a landlord role for dashboard stats', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedUsers(pg);

      const response = await app.request(
        'http://localhost/api/landlord/dashboard-stats',
        { headers: { 'X-User-ID': '7' } },
        createEnv(db)
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: 'Forbidden: You do not have permission to access this resource',
      });
    } finally {
      await close();
    }
  });
});
