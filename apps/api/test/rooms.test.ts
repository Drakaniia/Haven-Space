import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createTestDb } from './pg';
import { createRoomsEnv } from './rooms.fixtures';

describe('room routes', () => {
  it('returns the fixed Bukidnon popular locations with the PHP response shape', async () => {
    const { db, close } = await createTestDb();
    try {
      // The chips are a curated list now (d30281a), not a query, so DB rows are ignored.
      const response = await app.request(
        'http://localhost/api/rooms/popular-locations?limit=2',
        {},
        createRoomsEnv(db)
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        data: {
          locations: [
            {
              name: 'Malaybalay City, Bukidnon',
              search_value: 'Malaybalay City, Bukidnon',
              property_count: 0,
              avg_price: 0,
              min_price: 0,
              max_price: 0,
              price_range: 'Various prices',
            },
            {
              name: 'Valencia City, Bukidnon',
              search_value: 'Valencia City, Bukidnon',
              property_count: 0,
              avg_price: 0,
              min_price: 0,
              max_price: 0,
              price_range: 'Various prices',
            },
          ],
        },
      });
    } finally {
      await close();
    }
  });

  it('returns every popular location when the limit exceeds the list', async () => {
    const { db, close } = await createTestDb();
    try {
      const response = await app.request(
        'http://localhost/api/rooms/popular-locations?limit=99',
        {},
        createRoomsEnv(db)
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.data.locations).toHaveLength(5);
    } finally {
      await close();
    }
  });

  it('returns public room listings with the PHP response shape', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(`
        INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified)
        VALUES (3, 'Ana', 'Reyes', 'ana@example.com', 'x', 'landlord', true, true);

        INSERT INTO addresses (id, address_line_1, city, province, latitude, longitude)
        VALUES (1, '123 Mabini St', 'Manila', 'Metro Manila', 14.5995, 120.9842);

        INSERT INTO properties (id, landlord_id, address_id, title, description, price, status, listing_moderation_status, created_at)
        VALUES (10, 3, 1, 'Pine House', 'Near campus', 4500, 'available', 'published', '2020-01-01 00:00:00+00');

        INSERT INTO amenities (property_id, amenity_name)
        VALUES
          (10, 'Laundry'),
          (10, 'WiFi');

        INSERT INTO property_photos (property_id, photo_url, is_cover, display_order)
        VALUES
          (10, '/uploads/cover.jpg', true, 0),
          (10, '/uploads/side.jpg', false, 1);

        INSERT INTO rooms (id, property_id, landlord_id, room_number, room_type, capacity, occupied, status, price, title)
        VALUES
          (100, 10, 3, 'A1', 'Single', 1, 0, 'available', 5000, 'Window room'),
          (101, 10, 3, 'A2', 'Shared', 2, 2, 'occupied', 4200, 'Shared room');

        INSERT INTO room_photos (room_id, photo_url, display_order)
        VALUES (100, '/uploads/room-a1.jpg', 0);
      `);

      const response = await app.request(
        'http://localhost/api/rooms/public?limit=20&offset=0',
        {},
        createRoomsEnv(db)
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body).toEqual({
        data: {
          properties: [
            {
              id: 10,
              title: 'Pine House',
              description: 'Near campus',
              address: '123 Mabini St',
              city: 'Manila',
              province: 'Metro Manila',
              // Spec D10: the headline price is the cheapest room (4200), not the
              // property's own price field (4500).
              price: 4200,
              latitude: 14.5995,
              longitude: 120.9842,
              rating: 4.5,
              reviews: 0,
              roomTypes: 'Available',
              availableRooms: 1,
              totalRooms: 2,
              capacity: '',
              minStay: '',
              availability: '',
              amenities: ['Laundry', 'WiFi'],
              image: '/uploads/cover.jpg',
              images: ['/uploads/cover.jpg', '/uploads/side.jpg'],
              badges: ['verified'],
              rooms: [
                {
                  id: 100,
                  room_number: 'A1',
                  room_name: 'Single',
                  type: 'Single',
                  capacity: 1,
                  occupied: 0,
                  free_slots: 1,
                  status: 'available',
                  availability: 'Available',
                  description: 'Window room',
                  price: 5000,
                  photos: ['/uploads/room-a1.jpg'],
                  image: '/uploads/room-a1.jpg',
                },
                {
                  id: 101,
                  room_number: 'A2',
                  room_name: 'Shared',
                  type: 'Shared',
                  capacity: 2,
                  occupied: 2,
                  free_slots: 0,
                  status: 'occupied',
                  availability: 'Occupied',
                  description: 'Shared room',
                  price: 4200,
                  photos: [],
                  image: '/assets/images/placeholder-room.svg',
                },
              ],
              landlord: {
                id: 3,
                name: 'Ana Reyes',
              },
              createdAt: expect.stringContaining('2020-01-01'),
            },
          ],
          total_count: 1,
          limit: 20,
          offset: 0,
        },
      });
    } finally {
      await close();
    }
  });

  it('applies public listing filters and caps limit at 50', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(`
        INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified)
        VALUES (3, 'Ana', 'Reyes', 'ana@example.com', 'x', 'landlord', true, true);

        INSERT INTO addresses (id, address_line_1, city, province)
        VALUES
          (1, '1 Colon St', 'Cebu City', 'Cebu'),
          (2, '2 Ayala Ave', 'Makati', 'Metro Manila');

        INSERT INTO properties (id, landlord_id, address_id, title, description, price, status, listing_moderation_status)
        VALUES
          (10, 3, 1, 'Cebu Budget', 'Near IT Park', 3000, 'available', 'published'),
          (11, 3, 1, 'Cebu Luxury', 'Penthouse', 9000, 'available', 'published'),
          (12, 3, 2, 'Makati Suite', 'CBD', 4000, 'available', 'published');
      `);

      const response = await app.request(
        'http://localhost/api/rooms/public?search=cebu&price_min=1000&price_max=5000&sort_by=price-low&limit=99&offset=0',
        {},
        createRoomsEnv(db)
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.data.limit).toBe(50);
      expect(body.data.offset).toBe(0);
      expect(body.data.total_count).toBe(1);
      expect(body.data.properties.map((p: { id: number }) => p.id)).toEqual([10]);
    } finally {
      await close();
    }
  });

  it('matches popular-location search values against city and province', async () => {
    // Regression: the popular-location chips send "City, Province" (e.g. "Sampaloc, Manila"),
    // which previously matched no row because the search only looked at title/address/description.
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(`
        INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified)
        VALUES (3, 'Ana', 'Reyes', 'ana@example.com', 'x', 'landlord', true, true);

        INSERT INTO addresses (id, address_line_1, city, province)
        VALUES
          (1, '10 Espana Blvd', 'Sampaloc', 'Manila'),
          (2, '20 Katipunan Ave', 'Quezon City', 'Metro Manila');

        INSERT INTO properties (id, landlord_id, address_id, title, description, price, status, listing_moderation_status)
        VALUES
          (10, 3, 1, 'University Dorm', 'Walk to campus', 4500, 'available', 'published'),
          (11, 3, 2, 'Hilltop House', 'Quiet street', 4500, 'available', 'published');
      `);

      const response = await app.request(
        'http://localhost/api/rooms/public?search=Sampaloc%2C%20Manila',
        {},
        createRoomsEnv(db)
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.data.total_count).toBe(1);
      expect(body.data.properties[0].id).toBe(10);
    } finally {
      await close();
    }
  });

  it('ignores comma-only search values', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(`
        INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified)
        VALUES (3, 'Ana', 'Reyes', 'ana@example.com', 'x', 'landlord', true, true);

        INSERT INTO addresses (id, address_line_1, city, province)
        VALUES (1, '10 Espana Blvd', 'Sampaloc', 'Manila');

        INSERT INTO properties (id, landlord_id, address_id, title, description, price, status, listing_moderation_status)
        VALUES (10, 3, 1, 'University Dorm', 'Walk to campus', 4500, 'available', 'published');
      `);

      const response = await app.request(
        'http://localhost/api/rooms/public?search=,,',
        {},
        createRoomsEnv(db)
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      // No terms -> no search filter applied, so the published listing is returned.
      expect(body.data.total_count).toBe(1);
    } finally {
      await close();
    }
  });
});
