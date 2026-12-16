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

describe('boarder saved-listing soft-delete lifecycle', () => {
  it('revives a soft-deleted saved listing instead of violating the unique index', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(`
        INSERT INTO users (first_name, last_name, email, password_hash, role, is_verified, email_verified)
        VALUES ('Bea', 'Boarder', 'bea.saved@example.com', 'x', 'boarder', true, true);

        INSERT INTO users (first_name, last_name, email, password_hash, role, is_verified, email_verified)
        VALUES ('Ana', 'Reyes', 'ana.saved@example.com', 'x', 'landlord', true, true);

        INSERT INTO addresses (address_line_1, city, province)
        VALUES ('1 Mabini St', 'Manila', 'Metro Manila');

        INSERT INTO properties (landlord_id, address_id, title, description, status, listing_moderation_status)
        VALUES (2, 1, 'Pine House', 'Near campus', 'available', 'published');
      `);
      const env = createEnv(db);
      const headers = { 'Content-Type': 'application/json', 'X-User-ID': '1' };
      const url = 'http://localhost/api/boarder/saved-listings';

      expect(
        (
          await app.request(
            url,
            { method: 'POST', headers, body: JSON.stringify({ property_id: 1 }) },
            env
          )
        ).status
      ).toBe(201);
      expect(
        (
          await app.request(
            url,
            { method: 'DELETE', headers, body: JSON.stringify({ property_id: 1 }) },
            env
          )
        ).status
      ).toBe(200);

      // Regression: re-saving after an unsave used to violate UNIQUE(boarder_id, property_id) → 500.
      const resave = await app.request(
        url,
        { method: 'POST', headers, body: JSON.stringify({ property_id: 1 }) },
        env
      );
      expect(resave.status).toBe(201);

      const list = await app.request(url, { headers }, env);
      expect((await list.json()).count).toBe(1);
      expect(
        (await pg.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM saved_listings')).rows[0].n
      ).toBe(1);
      expect(
        (await pg.query<{ deleted_at: string | null }>('SELECT deleted_at FROM saved_listings'))
          .rows[0].deleted_at
      ).toBeNull();
    } finally {
      await close();
    }
  });
});
