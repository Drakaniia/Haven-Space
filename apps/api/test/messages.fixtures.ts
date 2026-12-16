import type { PGlite } from '@electric-sql/pglite';

import type { Env } from '../src/env';
import app from '../src/index';
import { createTestDb } from './pg';

export const LARA = 3;
export const BENNY = 2;
export const CARA = 4;
export const MILO = 5;

function jsonHeaders(userId: number): HeadersInit {
  return { 'X-User-ID': String(userId), 'Content-Type': 'application/json' };
}

let activeEnv: Env;
let activeClose: (() => Promise<void>) | null = null;

export async function post(path: string, userId: number, body?: unknown): Promise<Response> {
  return app.request(
    `http://localhost${path}`,
    {
      method: 'POST',
      headers: jsonHeaders(userId),
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    activeEnv
  );
}

export async function get(path: string, userId: number): Promise<Response> {
  return app.request(`http://localhost${path}`, { headers: jsonHeaders(userId) }, activeEnv);
}

export async function del(path: string, userId: number): Promise<Response> {
  return app.request(
    `http://localhost${path}`,
    { method: 'DELETE', headers: jsonHeaders(userId) },
    activeEnv
  );
}

export async function teardown(): Promise<void> {
  if (activeClose) {
    const close = activeClose;
    activeClose = null;
    await close();
  }
}

/** Two landlords, two boarders, an application linking Benny to Lara, and a spare landlord pool. */
export async function setup(): Promise<PGlite> {
  await teardown();
  const { pg, db, close } = await createTestDb();
  activeClose = close;

  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status)
    VALUES
      (1, 'Ada', 'Admin', 'admin@example.com', 'admin', true, true, 'active'),
      (2, 'Benny', 'Boarder', 'benny@example.com', 'boarder', true, true, 'active'),
      (3, 'Lara', 'Landlord', 'lara@example.com', 'landlord', true, true, 'active'),
      (4, 'Cara', 'Boarder', 'cara@example.com', 'boarder', true, true, 'active'),
      (5, 'Milo', 'Landlord', 'milo@example.com', 'landlord', true, true, 'active'),
      (6, 'Nina', 'Landlord', 'nina@example.com', 'landlord', true, true, 'active'),
      (7, 'Omar', 'Landlord', 'omar@example.com', 'landlord', true, true, 'active'),
      (8, 'Pia', 'Landlord', 'pia@example.com', 'landlord', true, true, 'active'),
      (9, 'Quincy', 'Landlord', 'quincy@example.com', 'landlord', true, true, 'active');

    INSERT INTO properties (id, landlord_id, title, price, listing_moderation_status, status)
    VALUES
      (10, ${LARA}, 'Lara Boarding House', 4500, 'published', 'available'),
      (11, ${MILO}, 'Milo Boarding House', 5200, 'published', 'available'),
      (12, ${LARA}, 'Lara Annex', 3800, 'published', 'available');

    INSERT INTO rooms (id, property_id, landlord_id, title, price, status)
    VALUES (100, 10, ${LARA}, 'Room A', 4500, 'available');

    INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status)
    VALUES (200, ${BENNY}, ${LARA}, 100, 'I want this room.', 'pending');

    SELECT setval(pg_get_serial_sequence('users', 'id'), 20);
    SELECT setval(pg_get_serial_sequence('properties', 'id'), 20);
    SELECT setval(pg_get_serial_sequence('rooms', 'id'), 200);
    SELECT setval(pg_get_serial_sequence('applications', 'id'), 300);
  `);

  activeEnv = {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };

  return pg;
}

/** Benny opens the inquiry thread with Lara about listing 10. */
export async function openInquiry(): Promise<number> {
  const response = await post('/api/messages/threads', BENNY, {
    counterpart_id: LARA,
    property_id: 10,
  });
  const body = (await response.json()) as { data: { thread: { id: number } } };

  return body.data.thread.id;
}
