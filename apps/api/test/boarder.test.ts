import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import app from '../src/index';
import { createTestDb } from './pg';

function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };
}

async function seedBoarderFixture(pg: PGlite): Promise<void> {
  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified, account_status)
    VALUES
      (7, 'Benny', 'Boarder', 'boarder@example.com', 'x', 'boarder', true, true, 'active'),
      (9, 'Ana', 'Reyes', 'ana@example.com', 'x', 'landlord', true, true, 'active');

    INSERT INTO addresses (id, address_line_1, city, province, latitude, longitude)
    VALUES
      (1, '123 Mabini St', 'Manila', 'Metro Manila', 14.5995, 120.9842);

    INSERT INTO properties (id, landlord_id, address_id, title, description, price, status, listing_moderation_status)
    VALUES
      (10, 9, 1, 'Pine House', 'Near campus', 4500, 'available', 'published'),
      (11, 9, 1, 'Hidden House', 'Not live', 4500, 'hidden', 'published');

    INSERT INTO property_photos (id, property_id, photo_url, is_cover, display_order)
    VALUES
      (1, 10, '/uploads/cover.jpg', true, 0);

    INSERT INTO rooms (id, property_id, landlord_id, title, price, status)
    VALUES
      (100, 10, 9, 'Single Room', 5000, 'available');
  `);
}

describe('boarder saved-listing routes', () => {
  it('returns saved listings with the PHP response shape', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedBoarderFixture(pg);
      await pg.exec(`
        INSERT INTO saved_listings (id, boarder_id, property_id, room_id, saved_at)
        VALUES (15, 7, 10, 100, '2026-05-01 10:00:00+00');
      `);

      const response = await app.request(
        'http://localhost/api/boarder/saved-listings',
        { headers: { 'X-User-ID': '7' } },
        createEnv(db)
      );

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toEqual({
        success: true,
        data: [
          {
            id: 15,
            saved_at: expect.stringContaining('2026-05-01'),
            property: {
              id: 10,
              title: 'Pine House',
              description: 'Near campus',
              address: '123 Mabini St',
              latitude: 14.5995,
              longitude: 120.9842,
              price: 4500,
              status: 'available',
              cover_image: '/uploads/cover.jpg',
              landlord: {
                name: 'Ana Reyes',
                email: 'ana@example.com',
              },
            },
            room: {
              id: 100,
              title: 'Single Room',
              price: 5000,
              status: 'available',
            },
          },
        ],
        count: 1,
      });
    } finally {
      await close();
    }
  });

  it('checks whether a property is saved by the current boarder', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedBoarderFixture(pg);
      await pg.exec(`
        INSERT INTO saved_listings (id, boarder_id, property_id, room_id, saved_at)
        VALUES (15, 7, 10, 100, '2026-05-01 10:00:00+00');
      `);

      const response = await app.request(
        'http://localhost/api/boarder/saved-listings?property_id=10',
        { headers: { 'X-User-ID': '7' } },
        createEnv(db)
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        is_saved: true,
        saved_at: expect.stringContaining('2026-05-01'),
      });
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible auth errors for saved listings', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedBoarderFixture(pg);
      const env = createEnv(db);

      const missingTokenResponse = await app.request(
        'http://localhost/api/boarder/saved-listings',
        {},
        env
      );
      const landlordResponse = await app.request(
        'http://localhost/api/boarder/saved-listings',
        { headers: { 'X-User-ID': '9' } },
        env
      );

      expect(missingTokenResponse.status).toBe(401);
      expect(await missingTokenResponse.json()).toEqual({ error: 'No token provided' });

      expect(landlordResponse.status).toBe(403);
      expect(await landlordResponse.json()).toEqual({ error: 'Access denied. Boarders only.' });
    } finally {
      await close();
    }
  });

  it('saves a property with the PHP response shape', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedBoarderFixture(pg);

      const response = await app.request(
        'http://localhost/api/boarder/saved-listings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ property_id: 10, room_id: 100 }),
        },
        createEnv(db)
      );
      const body = await response.json();

      expect(response.status).toBe(201);
      expect(body.success).toBe(true);
      expect(body.message).toBe('Property saved successfully');
      expect(body.data.id).toBeGreaterThan(0);
      expect(body.data.property_id).toBe(10);
      expect(body.data.room_id).toBe(100);
      expect(typeof body.data.saved_at).toBe('string');
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible save validation errors', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedBoarderFixture(pg);
      await pg.exec(`
        INSERT INTO saved_listings (id, boarder_id, property_id, saved_at)
        VALUES (15, 7, 10, '2026-05-01 10:00:00+00');
      `);
      const env = createEnv(db);

      const missingPropertyResponse = await app.request(
        'http://localhost/api/boarder/saved-listings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({}),
        },
        env
      );
      const notFoundResponse = await app.request(
        'http://localhost/api/boarder/saved-listings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ property_id: 404 }),
        },
        env
      );
      const duplicateResponse = await app.request(
        'http://localhost/api/boarder/saved-listings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ property_id: 10 }),
        },
        env
      );

      expect(missingPropertyResponse.status).toBe(400);
      expect(await missingPropertyResponse.json()).toEqual({ error: 'Property ID is required' });

      expect(notFoundResponse.status).toBe(404);
      expect(await notFoundResponse.json()).toEqual({ error: 'Property not found' });

      expect(duplicateResponse.status).toBe(409);
      expect(await duplicateResponse.json()).toEqual({ error: 'Property already saved' });
    } finally {
      await close();
    }
  });

  it('rejects unavailable properties and missing rooms when saving', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedBoarderFixture(pg);
      const env = createEnv(db);

      const unavailablePropertyResponse = await app.request(
        'http://localhost/api/boarder/saved-listings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ property_id: 11 }),
        },
        env
      );
      const missingRoomResponse = await app.request(
        'http://localhost/api/boarder/saved-listings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ property_id: 10, room_id: 999 }),
        },
        env
      );

      expect(unavailablePropertyResponse.status).toBe(400);
      expect(await unavailablePropertyResponse.json()).toEqual({
        error: 'Property is not available for saving',
      });

      expect(missingRoomResponse.status).toBe(404);
      expect(await missingRoomResponse.json()).toEqual({ error: 'Room not found' });
    } finally {
      await close();
    }
  });

  it('removes a saved property with the PHP response shape', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedBoarderFixture(pg);
      await pg.exec(`
        INSERT INTO saved_listings (id, boarder_id, property_id, saved_at)
        VALUES (15, 7, 10, '2026-05-01 10:00:00+00');
      `);

      const response = await app.request(
        'http://localhost/api/boarder/saved-listings',
        {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ property_id: 10 }),
        },
        createEnv(db)
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        message: 'Property removed from saved listings',
      });

      const deletedRow = (
        await pg.query<{ deleted_at: string | null }>(
          'SELECT deleted_at FROM saved_listings WHERE id = 15'
        )
      ).rows[0];
      expect(deletedRow.deleted_at).not.toBeNull();
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible remove validation errors', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedBoarderFixture(pg);
      const env = createEnv(db);

      const missingPropertyResponse = await app.request(
        'http://localhost/api/boarder/saved-listings',
        {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({}),
        },
        env
      );
      const notFoundResponse = await app.request(
        'http://localhost/api/boarder/saved-listings',
        {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ property_id: 404 }),
        },
        env
      );

      expect(missingPropertyResponse.status).toBe(400);
      expect(await missingPropertyResponse.json()).toEqual({ error: 'Property ID is required' });

      expect(notFoundResponse.status).toBe(404);
      expect(await notFoundResponse.json()).toEqual({ error: 'Saved listing not found' });
    } finally {
      await close();
    }
  });
});
