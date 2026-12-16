import type { PGlite } from '@electric-sql/pglite';
import { expect } from 'vitest';

import type { Env } from '../src/env';
import app from '../src/index';
import { createTestDb } from './pg';

let activeClose: (() => Promise<void>) | null = null;

export async function teardown(): Promise<void> {
  if (activeClose) {
    const close = activeClose;
    activeClose = null;
    await close();
  }
}

export async function setup(): Promise<{ pg: PGlite; env: Env; close: () => Promise<void> }> {
  await teardown();
  const { pg, db, close } = await createTestDb();
  activeClose = close;

  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified, account_status)
    VALUES
      (1, 'Ada', 'Admin', 'admin@example.com', 'h', 'admin', true, true, 'active'),
      (2, 'Ana', 'One', 'a@example.com', 'h', 'boarder', true, true, 'active'),
      (3, 'Lara', 'Landlord', 'l@example.com', 'h', 'landlord', true, true, 'active'),
      (4, 'Bea', 'Two', 'b@example.com', 'h', 'boarder', true, true, 'active'),
      (5, 'Carl', 'Three', 'c@example.com', 'h', 'boarder', true, true, 'active'),
      (6, 'Dina', 'Four', 'd@example.com', 'h', 'boarder', true, true, 'active');
    INSERT INTO addresses (id, address_line_1, city, province) VALUES (5, '1 St', 'Manila', 'NCR');
    INSERT INTO properties (id, landlord_id, address_id, title, price, deposit, listing_moderation_status, status, gender_preference)
    VALUES (10, 3, 5, 'Flow House', 6500, 1500, 'published', 'available', 'female'),
           (11, 3, 5, 'Boys House', 4000, 1000, 'published', 'available', 'male');
    INSERT INTO rooms (id, property_id, landlord_id, room_number, title, price, deposit, capacity, occupied, status)
    VALUES (100, 10, 3, 'A1', 'A1', 5000, 1500, 2, 0, 'available'),
           (101, 10, 3, 'A2', 'A2', 5000, 1500, 2, 1, 'available'),
           (110, 11, 3, 'B1', 'B1', 4000, 1000, 4, 0, 'available');

    SELECT setval(pg_get_serial_sequence('users', 'id'), 20);
    SELECT setval(pg_get_serial_sequence('addresses', 'id'), 20);
    SELECT setval(pg_get_serial_sequence('properties', 'id'), 20);
    SELECT setval(pg_get_serial_sequence('rooms', 'id'), 200);
  `);

  return {
    pg,
    close,
    env: {
      APP_ENV: 'test',
      APP_ORIGIN: 'http://localhost',
      JWT_SECRET: 's',
      TEST_DB: db,
    } as unknown as Env,
  };
}

export const call = (env: Env, method: string, path: string, user: string, body?: object) =>
  app.request(
    `http://localhost${path}`,
    {
      method,
      headers: { 'Content-Type': 'application/json', 'X-User-ID': user },
      body: body ? JSON.stringify(body) : undefined,
    },
    env
  );

export const json = async (response: Response) => (await response.json()) as any;

export const baseProfile = {
  display_name: 'Ana',
  birth_date: '2000-05-01',
  gender: 'female',
  occupation_type: 'student',
  school_or_workplace: 'UP Manila',
  preferred_city: 'Manila',
  budget_min: 3000,
  budget_max: 6000,
  preferred_roommate_gender: 'female',
  move_in_date: '2027-01-15',
  preferred_room_type: 'shared',
  max_roommates: 1,
  sleep_schedule: 'early',
  cleanliness: 'very',
  smoking: 'non_smoker',
  smoking_strict: true,
  environment: 'quiet',
  social: 'balanced',
  other_habits: '',
  about_me: 'Nursing student.',
};

export async function createProfile(env: Env, user: string, overrides: object = {}) {
  const response = await call(env, 'PUT', '/api/roommates/profile', user, {
    ...baseProfile,
    ...overrides,
  });
  expect(response.status).toBe(200);
}

/** Ana (2) and Bea (4) both female, compatible; returns their connection id. */
export async function connectAnaAndBea(env: Env): Promise<number> {
  await createProfile(env, '2');
  await createProfile(env, '4', { display_name: 'Bea' });
  const sent = await json(
    await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 })
  );
  expect(
    (await call(env, 'POST', `/api/roommates/requests/${sent.data.id}/accept`, '4')).status
  ).toBe(200);
  return sent.data.id;
}
