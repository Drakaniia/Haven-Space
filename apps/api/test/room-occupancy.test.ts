import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import { freeRoom, occupyRoom } from '../src/features/applications/repositories/application-writes';
import app from '../src/index';
import { createTestDb } from './pg';

/**
 * Per-room occupancy (spec `create-listing-room-details` R9) is SQL-level
 * behaviour — a delta count plus a status that only flips when the room is
 * actually full — so it is verified against a real Postgres (PGlite) database.
 */
function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };
}

async function seedPropertyWithRoom(pg: PGlite, capacity: number): Promise<void> {
  await pg.exec(`
    INSERT INTO users (first_name, last_name, email, password_hash, role, is_verified, email_verified)
    VALUES
      ('Ana', 'Reyes', 'ana.occupancy@example.com', 'x', 'landlord', true, true),
      ('Bea', 'Boarder', 'bea.occupancy@example.com', 'x', 'boarder', true, true),
      ('Cara', 'Boarder', 'cara.occupancy@example.com', 'x', 'boarder', true, true);

    INSERT INTO addresses (address_line_1, city, province)
    VALUES ('1 Mabini St', 'Manila', 'Metro Manila');

    INSERT INTO properties (landlord_id, address_id, title, description, status, listing_moderation_status)
    VALUES (1, 1, 'Pine House', 'Near campus', 'available', 'published');

    INSERT INTO rooms (property_id, landlord_id, room_number, room_type, title, price, capacity, occupied, status)
    VALUES (1, 1, 'Room 1', 'shared', 'Shared Room - Room 1', 3000, ${capacity}, 0, 'available');
  `);
}

async function roomRow(pg: PGlite): Promise<{ occupied: number; status: string }> {
  return (
    await pg.query<{ occupied: number; status: string }>(
      'SELECT occupied, status FROM rooms WHERE id = 1'
    )
  ).rows[0];
}

describe('per-room occupancy', () => {
  it('fills slots one booking at a time and only marks the room occupied when full', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedPropertyWithRoom(pg, 2);

      await occupyRoom(db, 1);
      expect(await roomRow(pg)).toEqual({ occupied: 1, status: 'available' });

      await occupyRoom(db, 1);
      expect(await roomRow(pg)).toEqual({ occupied: 2, status: 'occupied' });

      await freeRoom(db, 1);
      expect(await roomRow(pg)).toEqual({ occupied: 1, status: 'available' });

      await freeRoom(db, 1);
      expect(await roomRow(pg)).toEqual({ occupied: 0, status: 'available' });

      // Never goes negative, even if a leave arrives twice.
      await freeRoom(db, 1);
      expect(await roomRow(pg)).toEqual({ occupied: 0, status: 'available' });
    } finally {
      await close();
    }
  });

  it('keeps a maintenance room in maintenance when a booking is confirmed', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedPropertyWithRoom(pg, 1);
      await pg.exec("UPDATE rooms SET status = 'maintenance' WHERE id = 1");

      await occupyRoom(db, 1);

      expect(await roomRow(pg)).toEqual({ occupied: 1, status: 'maintenance' });
    } finally {
      await close();
    }
  });

  it('accepts applications while slots remain and rejects once the room is full', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedPropertyWithRoom(pg, 2);
      const env = createEnv(db);
      const url = 'http://localhost/api/boarder/applications';

      const apply = (userId: number) =>
        app.request(
          url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-ID': String(userId) },
            body: JSON.stringify({ room_id: 1, landlord_id: 1, message: 'Please consider me.' }),
          },
          env
        );

      // Two slots: both boarders can apply to the same shared room.
      expect((await apply(2)).status).toBe(201);
      expect((await apply(3)).status).toBe(201);

      // One more occupant than capacity: the room is full.
      await pg.exec('UPDATE rooms SET occupied = 2 WHERE id = 1');
      const fullResponse = await apply(2);
      expect(fullResponse.status).toBe(400);
      expect(await fullResponse.json()).toEqual({
        error: 'This room is already full and can no longer be applied to',
      });

      // Maintenance takes the room out of the funnel entirely.
      await pg.exec("UPDATE rooms SET status = 'maintenance', occupied = 0 WHERE id = 1");
      const maintenanceResponse = await apply(2);
      expect(maintenanceResponse.status).toBe(400);
      expect(await maintenanceResponse.json()).toEqual({
        error: 'This room is under maintenance and can no longer be applied to',
      });
    } finally {
      await close();
    }
  });
});
