import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import app from '../src/index';
import type { CalendarEvent } from '@haven-space/contracts/calendar';
import type { CalendarResult } from '../src/features/calendar/repositories/landlord-calendar';
import { manilaToday } from '../src/features/payments/repositories/helpers';
import { createTestDb } from './pg';

function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };
}

async function seedCalendarData(pg: PGlite): Promise<void> {
  await pg.exec(`
    INSERT INTO users (
      id, first_name, last_name, email, password_hash, role,
      is_verified, email_verified, account_status, boarder_status, created_at
    )
    VALUES
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'hash', 'boarder', true, true, 'active', 'confirmed', '2026-01-01 08:00:00+00'),
      (3, 'Lara', 'Landlord', 'landlord@example.com', 'hash', 'landlord', true, true, 'active', NULL, '2026-01-01 08:00:00+00'),
      (4, 'Rival', 'Landlord', 'rival@example.com', 'hash', 'landlord', true, true, 'active', NULL, '2026-01-01 08:00:00+00'),
      (7, 'Other', 'Boarder', 'other@example.com', 'hash', 'boarder', true, true, 'active', 'confirmed', '2026-01-01 08:00:00+00'),
      (8, 'Cora', 'Colandlord', 'cora@example.com', 'hash', 'landlord', true, true, 'active', NULL, '2026-01-01 08:00:00+00');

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

    INSERT INTO property_access (property_id, landlord_id, granted_by)
    VALUES (10, 8, 3);

    INSERT INTO applications (
      id, boarder_id, landlord_id, room_id, message, status, advance_amount,
      created_at, confirmed_at, updated_at, leave_request_status, leave_request_date,
      intended_leave_date
    )
    VALUES
      (200, 2, 3, 100, 'Me please.', 'confirmed', 6500, '2026-01-02 08:00:00+00', '2026-01-04 08:00:00+00', '2026-01-04 08:00:00+00', 'none', NULL, NULL),
      (201, 7, 4, 101, 'Me too.', 'confirmed', 0, '2026-01-05 08:00:00+00', '2026-01-05 08:00:00+00', '2026-01-05 08:00:00+00', 'none', NULL, NULL),
      (202, 2, 3, 100, 'Still waiting.', 'pending', 0, '2026-01-06 09:00:00+00', NULL, '2026-01-06 09:00:00+00', 'none', NULL, NULL),
      (203, 7, 3, 100, 'Turned down.', 'rejected', 0, '2026-01-07 09:00:00+00', NULL, '2026-01-07 09:00:00+00', 'none', NULL, NULL),
      (204, 2, 3, 100, 'Leaving soon.', 'confirmed', 0, '2026-01-08 09:00:00+00', '2026-01-09 09:00:00+00', '2026-01-09 09:00:00+00', 'pending', '2026-01-10', '2026-01-20'),
      (205, 2, 3, 100, 'Withdrawn.', 'cancelled', 0, '2026-01-11 09:00:00+00', NULL, '2026-01-11 09:00:00+00', 'none', NULL, NULL);

    INSERT INTO payments (
      id, boarder_id, landlord_id, room_id, property_id, amount, late_fee, due_date,
      paid_date, status, charge_type, period_start, period_end, created_at
    )
    VALUES
      (300, 2, 3, 100, 10, 6500, 0, '2026-01-10', NULL, 'pending', 'rent', '2026-01-01', '2026-01-31', '2026-01-01 08:00:00+00'),
      (301, 2, 3, 100, 10, 6500, 500, '2026-01-20', '2026-01-22 10:00:00+00', 'paid', 'rent', '2026-01-01', '2026-01-31', '2026-01-01 08:00:00+00'),
      (302, 2, 3, 100, 10, 6500, 0, '2026-01-12', NULL, 'cancelled', 'rent', NULL, NULL, '2026-01-01 08:00:00+00'),
      (303, 2, 3, 100, 10, 800, 0, '2026-01-31', NULL, 'pending', 'utility', NULL, NULL, '2026-01-01 08:00:00+00'),
      (304, 7, 4, 101, 11, 5000, 0, '2026-01-15', NULL, 'pending', 'rent', NULL, NULL, '2026-01-01 08:00:00+00');

    INSERT INTO announcements (id, landlord_id, title, description, category, priority, publish_date)
    VALUES
      (400, 3, 'Water interruption', 'No water on the 5th.', 'general', 'medium', '2026-01-05'),
      (401, 3, 'Future notice', 'Scheduled far ahead.', 'general', 'medium', '2099-01-15'),
      (402, 3, 'Deleted notice', 'Gone.', 'general', 'medium', '2026-01-06'),
      (403, 4, 'Rival notice', 'Not mine.', 'general', 'medium', '2026-01-07'),
      (404, 3, 'Flow House only', 'Just this property.', 'general', 'medium', '2026-01-08');

    UPDATE announcements SET deleted_at = '2026-01-06 09:00:00+00' WHERE id = 402;

    INSERT INTO announcement_properties (announcement_id, property_id)
    VALUES (404, 10);
  `);
}

async function setup(): Promise<{ env: Env; close: () => Promise<void> }> {
  const { pg, db, close } = await createTestDb();
  await seedCalendarData(pg);

  return { env: createEnv(db), close };
}

async function getCalendar(
  env: Env,
  query: string,
  userId = '3'
): Promise<{ status: number; body: { data?: CalendarResult; error?: string } }> {
  const response = await app.request(
    `http://localhost/api/landlord/calendar?${query}`,
    { headers: { 'X-User-ID': userId } },
    env
  );

  return { status: response.status, body: (await response.json()) as never };
}

const JANUARY = 'from=2026-01-01&to=2026-02-01';
const FAR_FUTURE = 'from=2099-01-01&to=2099-02-01';

function eventKey(event: CalendarEvent): string {
  return event.id;
}

describe('GET /api/landlord/calendar', () => {
  it('aggregates the window with derived statuses and a money summary', async () => {
    const { env, close } = await setup();
    try {
      const { status, body } = await getCalendar(env, JANUARY);
      const data = body.data!;

      expect(status).toBe(200);
      expect(data.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(data.today).toBe(manilaToday());
      expect(data.window).toEqual({ from: '2026-01-01', to: '2026-02-01' });
      expect(data.truncated).toBe(false);
      expect(data.total).toBe(data.events.length);
      expect(data.counts).toEqual({ money: 4, tenancy: 4, applications: 5, content: 2 });

      const overdue = data.events.find(event => eventKey(event) === 'charge:300:charge_due')!;
      expect(overdue.status).toBe('overdue');
      expect(overdue.date).toBe('2026-01-10');
      expect(overdue.amount).toBe(6500);
      expect(overdue.subject).toBe('Benny Boarder');
      expect(overdue.room).toEqual({ id: 100, name: 'A1' });
      expect(overdue.property).toEqual({ id: 10, name: 'Flow House' });
      expect(overdue.link).toEqual({ to: '/landlord/payments', label: 'View ledger' });

      const lastDay = data.events.find(event => eventKey(event) === 'charge:303:charge_due')!;
      expect(lastDay.status).toBe('pending');

      const settled = data.events.find(event => eventKey(event) === 'charge:301:charge_due')!;
      const received = data.events.find(
        event => eventKey(event) === 'charge:301:payment_received'
      )!;
      expect(settled.status).toBe('paid');
      expect(settled.amount).toBe(7000);
      expect(received.date).toBe('2026-01-22');
      expect(received.status).toBe('paid');

      expect(data.summary).toEqual({
        due_amount: 14300,
        collected_amount: 7000,
        overdue_count: 1,
        overdue_amount: 6500,
      });
    } finally {
      await close();
    }
  });

  it('keeps cancelled, withdrawn, deleted and rejected rows off the grid', async () => {
    const { env, close } = await setup();
    try {
      const { body } = await getCalendar(env, JANUARY);
      const ids = body.data!.events.map(eventKey);

      expect(ids).not.toContain('charge:302:charge_due');
      expect(ids.some(id => id.startsWith('application:203'))).toBe(false);
      expect(ids.some(id => id.startsWith('application:205'))).toBe(false);
      expect(ids.some(id => id.startsWith('announcement:402'))).toBe(false);
      expect(ids).not.toContain('charge:304:charge_due');
      expect(ids.some(id => id.startsWith('announcement:403'))).toBe(false);

      const leave = ids.find(id => id.endsWith('tenancy_move_out'));
      expect(leave).toBe('application:204:tenancy_move_out');
    } finally {
      await close();
    }
  });

  it('marks the accepted transition as approximate and the confirmation as exact', async () => {
    const { env, close } = await setup();
    try {
      const { body } = await getCalendar(env, JANUARY);
      const events = body.data!.events;

      const accepted = events.find(
        event => eventKey(event) === 'application:200:application_accepted'
      )!;
      const confirmed = events.find(
        event => eventKey(event) === 'application:200:application_confirmed'
      )!;

      expect(accepted.approximate).toBe(true);
      expect(confirmed.approximate).toBe(false);
      expect(confirmed.status).toBe('confirmed');
    } finally {
      await close();
    }
  });

  it('scopes to one property and to a co-landlord grant', async () => {
    const { env, close } = await setup();
    try {
      const owned = await getCalendar(env, `${JANUARY}&propertyId=10`);
      expect(owned.body.data!.property_id).toBe(10);
      expect(owned.body.data!.counts.money).toBe(4);

      const inaccessible = await getCalendar(env, `${JANUARY}&propertyId=11`);
      expect(inaccessible.status).toBe(200);
      expect(inaccessible.body.data!.events).toEqual([]);
      expect(inaccessible.body.data!.total).toBe(0);

      const coLandlord = await getCalendar(env, JANUARY, '8');
      expect(coLandlord.body.data!.events.length).toBeGreaterThan(0);
      expect(
        coLandlord.body.data!.events.some(event => eventKey(event) === 'charge:300:charge_due')
      ).toBe(true);

      const rival = await getCalendar(env, JANUARY, '4');
      expect(rival.body.data!.events.map(eventKey)).toEqual([
        'application:201:tenancy_move_in',
        'application:201:application_accepted',
        'application:201:application_confirmed',
        'announcement:403:announcement_publish',
        'charge:304:charge_due',
      ]);
    } finally {
      await close();
    }
  });

  it('filters by family through the types parameter', async () => {
    const { env, close } = await setup();
    try {
      const { body } = await getCalendar(env, `${JANUARY}&types=money`);

      expect(body.data!.events.map(event => event.family)).toEqual([
        'money',
        'money',
        'money',
        'money',
      ]);
      expect(body.data!.counts).toEqual({ money: 4, tenancy: 0, applications: 0, content: 0 });
    } finally {
      await close();
    }
  });

  it('shows a future publish date as a scheduled announcement', async () => {
    const { env, close } = await setup();
    try {
      const { body } = await getCalendar(env, FAR_FUTURE);
      const scheduled = body.data!.events.find(
        event => eventKey(event) === 'announcement:401:announcement_publish'
      )!;

      expect(scheduled.status).toBe('submitted');
      expect(scheduled.date).toBe('2099-01-15');
    } finally {
      await close();
    }
  });

  it('labels a targeted announcement with its property', async () => {
    const { env, close } = await setup();
    try {
      const { body } = await getCalendar(env, JANUARY);
      const global = body.data!.events.find(
        event => eventKey(event) === 'announcement:400:announcement_publish'
      )!;
      const targeted = body.data!.events.find(
        event => eventKey(event) === 'announcement:404:announcement_publish'
      )!;

      expect(global.status).toBe('published');
      expect(global.property).toBeNull();
      expect(targeted.property).toEqual({ id: 10, name: 'Flow House' });
    } finally {
      await close();
    }
  });

  it('rejects a bad window, an oversized window and an unknown type', async () => {
    const { env, close } = await setup();
    try {
      const missing = await getCalendar(env, 'from=2026-01-01');
      expect(missing.status).toBe(400);

      const reversed = await getCalendar(env, 'from=2026-02-01&to=2026-01-01');
      expect(reversed.status).toBe(400);

      const oversized = await getCalendar(env, 'from=2026-01-01&to=2026-06-01');
      expect(oversized.status).toBe(400);

      const unknownType = await getCalendar(env, `${JANUARY}&types=rent`);
      expect(unknownType.status).toBe(400);
      expect(unknownType.body.error).toContain('rent');

      const badProperty = await getCalendar(env, `${JANUARY}&propertyId=zero`);
      expect(badProperty.status).toBe(400);
    } finally {
      await close();
    }
  });

  it('rejects a non-landlord session', async () => {
    const { env, close } = await setup();
    try {
      const { status } = await getCalendar(env, JANUARY, '2');

      expect(status).toBe(403);
    } finally {
      await close();
    }
  });
});
