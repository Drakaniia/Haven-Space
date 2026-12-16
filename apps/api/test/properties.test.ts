import { describe, expect, it } from 'vitest';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import app from '../src/index';
import { createTestDb } from './pg';

function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    TEST_DB: db,
  };
}

describe('properties routes', () => {
  it('returns all map properties with the PHP response shape and alias', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(`
        INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified)
        VALUES
          (3, 'Ana', 'Reyes', 'ana@example.com', 'x', 'landlord', true, true),
          (4, 'Ben', 'Santos', 'ben@example.com', 'x', 'landlord', true, true);

        INSERT INTO landlord_profiles (user_id, boarding_house_name)
        VALUES
          (3, 'Pine Rentals'),
          (4, '');

        INSERT INTO addresses (id, address_line_1, city, province, latitude, longitude)
        VALUES
          (1, '123 Mabini St', 'Manila', 'Metro Manila', 14.5995, 120.9842),
          (2, '456 Rizal Ave', 'Quezon City', 'Metro Manila', 14.6501, 121.0499);

        INSERT INTO properties (id, landlord_id, address_id, title, description, price, status, listing_moderation_status, created_at)
        VALUES
          (10, 3, 1, 'Pine House', 'Near campus', 4500, 'available', 'published', '2020-01-02 00:00:00+00'),
          (11, 4, 2, 'Maple House', '', 5200, 'available', 'published', '2020-01-01 00:00:00+00');

        INSERT INTO rooms (id, property_id, landlord_id, room_number, title, price, status)
        VALUES
          (100, 10, 3, 'A1', 'Room A1', 4500, 'available'),
          (101, 10, 3, 'A2', 'Room A2', 4500, 'occupied'),
          (102, 11, 4, 'B1', 'Room B1', 5200, 'occupied'),
          (103, 11, 4, 'B2', 'Room B2', 5200, 'occupied');

        INSERT INTO amenities (property_id, amenity_name)
        VALUES
          (10, 'Laundry'),
          (10, 'WiFi');

        INSERT INTO property_photos (property_id, photo_url, is_cover, display_order)
        VALUES
          (10, '/uploads/cover.jpg', true, 0),
          (10, '/uploads/side.jpg', false, 1);
      `);

      const response = await app.request('http://localhost/api/properties/all', {}, createEnv(db));
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body).toEqual({
        data: {
          properties: [
            {
              id: 10,
              name: 'Pine House',
              type: 'boarding-house',
              description: 'Near campus',
              address: '123 Mabini St',
              latitude: 14.5995,
              longitude: 120.9842,
              city: 'Manila',
              province: 'Metro Manila',
              price: 4500,
              status: 'active',
              total_rooms: 2,
              occupied_rooms: 1,
              occupancy_rate: 50,
              landlord_id: 3,
              landlord_name: 'Pine Rentals',
              created_at: expect.stringContaining('2020-01-02'),
              amenities: ['Laundry', 'WiFi'],
              photos: ['/uploads/cover.jpg', '/uploads/side.jpg'],
            },
            {
              id: 11,
              name: 'Maple House',
              type: 'boarding-house',
              description: '',
              address: '456 Rizal Ave',
              latitude: 14.6501,
              longitude: 121.0499,
              city: 'Quezon City',
              province: 'Metro Manila',
              price: 5200,
              status: 'full',
              total_rooms: 2,
              occupied_rooms: 2,
              occupancy_rate: 100,
              landlord_id: 4,
              landlord_name: 'Ben Santos',
              created_at: expect.stringContaining('2020-01-01'),
              amenities: [],
              photos: [],
            },
          ],
          total_count: 2,
        },
      });
    } finally {
      await close();
    }
  });

  it('returns an empty all-properties response for maps', async () => {
    const { db, close } = await createTestDb();
    try {
      const response = await app.request('http://localhost/api/properties/all', {}, createEnv(db));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        data: {
          properties: [],
          total_count: 0,
        },
      });
    } finally {
      await close();
    }
  });
});
