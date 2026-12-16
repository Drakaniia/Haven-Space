import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import app from '../src/index';
import { createTestDb } from './pg';

/**
 * Publish / unpublish (issue #99) is SQL-level behaviour — ownership, shared
 * access, the room requirement and the public-listing filter — so it runs
 * against a real Postgres (PGlite) database.
 */
// Users: 1 owner, 2 boarder, 3 other landlord, 4 co-manager, 5 admin.
async function seed(): Promise<{ pg: PGlite; env: Env; close: () => Promise<void> }> {
  const { pg, db, close } = await createTestDb();
  const users: Array<[string, string]> = [
    ['owner', 'landlord'],
    ['boarder', 'boarder'],
    ['stranger', 'landlord'],
    ['comanager', 'landlord'],
    ['admin', 'admin'],
  ];

  for (const [name, role] of users) {
    await pg.exec(
      `INSERT INTO users (first_name, last_name, email, password_hash, role, is_verified, email_verified)
       VALUES ('${name}', 'Test', '${name}.publication@example.com', 'x', '${role}', true, true)`
    );
  }

  await pg.exec(`
    INSERT INTO addresses (address_line_1, city, province)
    VALUES ('1 Mabini St', 'Manila', 'Metro Manila');

    INSERT INTO properties (landlord_id, address_id, title, description, status, listing_moderation_status)
    VALUES (1, 1, 'Pine House', 'Near campus', 'available', 'published');

    INSERT INTO rooms (property_id, landlord_id, room_number, room_type, title, price, capacity, occupied, status)
    VALUES (1, 1, 'Room 1', 'shared', 'Shared Room - Room 1', 3000, 2, 0, 'available');

    INSERT INTO property_access (property_id, landlord_id, granted_by)
    VALUES (1, 4, 1);
  `);

  return {
    pg,
    env: {
      APP_ENV: 'test',
      APP_ORIGIN: 'http://localhost',
      JWT_SECRET: 'test-secret',
      TEST_DB: db,
    },
    close,
  };
}

function request(env: Env, userId: number, path: string, method: string, body?: unknown) {
  return app.request(
    `http://localhost${path}`,
    {
      method,
      headers: { 'Content-Type': 'application/json', 'X-User-ID': String(userId) },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env
  );
}

const setPublication = (env: Env, userId: number, status: string) =>
  request(env, userId, '/api/landlord/listings/1/publication', 'PATCH', { status });

const apply = (env: Env) =>
  request(env, 2, '/api/boarder/applications', 'POST', {
    room_id: 1,
    message: 'Please consider me.',
  });

async function publicTitles(env: Env): Promise<string[]> {
  const response = await app.request('http://localhost/api/rooms/public', {}, env);
  const body = (await response.json()) as { data: { properties: Array<{ title: string }> } };

  return body.data.properties.map(property => property.title);
}

async function propertyStatus(pg: PGlite): Promise<string> {
  return (await pg.query<{ status: string }>('SELECT status FROM properties WHERE id = 1')).rows[0]
    .status;
}

describe('listing publication (issue #99)', () => {
  it('unpublishing hides the listing and blocks new applications but keeps existing ones', async () => {
    const { pg, env, close } = await seed();
    try {
      expect(await publicTitles(env)).toEqual(['Pine House']);
      expect((await apply(env)).status).toBe(201);

      expect((await setPublication(env, 1, 'hidden')).status).toBe(200);
      expect(await propertyStatus(pg)).toBe('hidden');
      expect(await publicTitles(env)).toEqual([]);

      // The earlier application and the room are untouched.
      expect((await pg.query<{ status: string }>('SELECT status FROM applications')).rows).toEqual([
        { status: 'pending' },
      ]);
      expect(
        (
          await pg.query<{ status: string; deleted_at: string | null }>(
            'SELECT status, deleted_at FROM rooms'
          )
        ).rows
      ).toEqual([{ status: 'available', deleted_at: null }]);

      // A direct API call cannot apply to the unpublished property.
      await pg.exec('DELETE FROM applications');
      const blocked = await apply(env);
      expect(blocked.status).toBe(400);
      expect(await blocked.json()).toEqual({
        error: 'This property is not accepting applications right now',
      });
    } finally {
      await close();
    }
  });

  it('republishing restores visibility and applications without touching moderation', async () => {
    const { pg, env, close } = await seed();
    try {
      await setPublication(env, 1, 'hidden');
      expect((await setPublication(env, 1, 'available')).status).toBe(200);

      expect(await publicTitles(env)).toEqual(['Pine House']);
      expect((await apply(env)).status).toBe(201);
      expect(
        (
          await pg.query<{ listing_moderation_status: string }>(
            'SELECT listing_moderation_status FROM properties WHERE id = 1'
          )
        ).rows[0]
      ).toEqual({ listing_moderation_status: 'published' });
    } finally {
      await close();
    }
  });

  it('lets a co-manager and an admin toggle, but not a stranger or a boarder', async () => {
    const { pg, env, close } = await seed();
    try {
      expect((await setPublication(env, 3, 'hidden')).status).toBe(403);
      expect((await setPublication(env, 2, 'hidden')).status).toBe(403);
      expect(await propertyStatus(pg)).toBe('available');

      expect((await setPublication(env, 4, 'hidden')).status).toBe(200);
      expect(await propertyStatus(pg)).toBe('hidden');

      const adminResponse = await request(env, 5, '/api/admin/properties/1/publication', 'PATCH', {
        status: 'available',
      });
      expect(adminResponse.status).toBe(200);
      expect(await propertyStatus(pg)).toBe('available');

      // Landlords cannot reach the admin route.
      expect(
        (
          await request(env, 3, '/api/admin/properties/1/publication', 'PATCH', {
            status: 'hidden',
          })
        ).status
      ).toBe(403);
    } finally {
      await close();
    }
  });

  it('leaves drafts to the editor and refuses to publish a listing with no rooms', async () => {
    const { pg, env, close } = await seed();
    try {
      await pg.exec("UPDATE properties SET status = 'draft' WHERE id = 1");
      expect((await setPublication(env, 1, 'available')).status).toBe(409);
      expect(await propertyStatus(pg)).toBe('draft');

      await pg.exec("UPDATE properties SET status = 'hidden' WHERE id = 1");
      await pg.exec('UPDATE rooms SET deleted_at = CURRENT_TIMESTAMP WHERE id = 1');
      expect((await setPublication(env, 1, 'available')).status).toBe(409);
      expect(await propertyStatus(pg)).toBe('hidden');

      expect((await setPublication(env, 1, 'draft')).status).toBe(400);
    } finally {
      await close();
    }
  });
});
