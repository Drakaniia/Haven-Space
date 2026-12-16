import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createTestDb } from './pg';
import { createRoomsEnv } from './rooms.fixtures';

describe('room routes', () => {
  it('returns room detail with the PHP response envelope', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(`
        INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified)
        VALUES (3, 'Ana', 'Reyes', 'ana@example.com', 'x', 'landlord', true, true);

        INSERT INTO addresses (id, address_line_1, city, province, latitude, longitude)
        VALUES (1, '123 Mabini St', 'Manila', 'Metro Manila', 14.5995, 120.9842);

        INSERT INTO properties (
          id, landlord_id, address_id, title, description, property_type,
          price, deposit, advance, min_stay, house_rules, gender_preference, property_rules,
          status, listing_moderation_status, created_at
        )
        VALUES
          (
            10, 3, 1, 'Pine House', 'Near campus', 'boarding-house',
            4500, 2000, '1 month', '3 months', '["No smoking","Quiet hours"]'::jsonb, 'female', 'Keep shared areas clean.',
            'available', 'published', '2020-01-01 00:00:00+00'
          ),
          (
            11, 3, 1, 'Second House', 'Another listing', 'boarding-house',
            5000, 2000, 'None', '', '[]'::jsonb, 'any', '',
            'available', 'published', '2020-01-02 00:00:00+00'
          );

        INSERT INTO amenities (property_id, amenity_name)
        VALUES (10, 'WiFi');

        INSERT INTO property_photos (property_id, photo_url, is_cover, display_order)
        VALUES (10, '/uploads/cover.jpg', true, 0);

        INSERT INTO rooms (id, property_id, landlord_id, room_number, room_type, capacity, occupied, deposit, status, price, title, description, size)
        VALUES (100, 10, 3, 'A1', 'Single', 1, 0, 1000, 'available', 5000, 'Window room', 'Bright private room', 12);

        INSERT INTO room_photos (room_id, photo_url, display_order)
        VALUES (100, '/uploads/room-a1.jpg', 0);
      `);

      const response = await app.request(
        'http://localhost/api/rooms/detail?id=10',
        {},
        createRoomsEnv(db)
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body).toEqual({
        data: {
          id: 10,
          title: 'Pine House',
          description: 'Near campus',
          address: '123 Mabini St',
          city: 'Manila',
          province: 'Metro Manila',
          // Same headline rule as the browse list (spec D10).
          price: 5000,
          latitude: 14.5995,
          longitude: 120.9842,
          propertyType: 'boarding-house',
          deposit: '2000',
          advance: '1 month',
          minStay: '3 months',
          capacity: '',
          availabilityStatus: '',
          rating: 4.5,
          reviews: 0,
          roomTypes: 'Single',
          availability: 'Available Now',
          availableRooms: 1,
          totalRooms: 1,
          amenities: ['WiFi'],
          houseRules: ['No smoking', 'Quiet hours'],
          genderPreference: 'female',
          propertyRules: 'Keep shared areas clean.',
          images: ['/uploads/cover.jpg'],
          coverImage: '/uploads/cover.jpg',
          badges: ['verified'],
          rooms: [
            {
              id: 100,
              roomNumber: 'A1',
              roomType: 'Single',
              price: 5000,
              deposit: 1000,
              advancePayment: null,
              floorNumber: null,
              status: 'available',
              capacity: 1,
              occupied: 0,
              freeSlots: 1,
              description: 'Bright private room',
              size: 12,
              images: ['/uploads/room-a1.jpg'],
              furnishing: 'Not specified',
            },
          ],
          landlord: {
            id: 3,
            name: 'Ana Reyes',
            properties: 2,
            rating: 4.7,
          },
          createdAt: expect.stringContaining('2020-01-01'),
        },
      });
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible room detail errors', async () => {
    const { db, close } = await createTestDb();
    try {
      const env = createRoomsEnv(db);
      const missingIdResponse = await app.request('http://localhost/api/rooms/detail', {}, env);
      const notFoundResponse = await app.request(
        'http://localhost/api/rooms/detail?id=404',
        {},
        env
      );

      expect(missingIdResponse.status).toBe(400);
      expect(await missingIdResponse.json()).toEqual({ error: 'Property ID is required' });

      expect(notFoundResponse.status).toBe(404);
      expect(await notFoundResponse.json()).toEqual({ error: 'Property not found' });
    } finally {
      await close();
    }
  });

  it('returns similar rooms with the PHP response shape and capped limit', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(`
        INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified)
        VALUES (3, 'Ana', 'Reyes', 'ana@example.com', 'x', 'landlord', true, true);

        INSERT INTO addresses (id, address_line_1, city, province)
        VALUES
          (1, '123 Mabini St', 'Manila', 'Metro Manila'),
          (2, '456 Rizal Ave', 'Manila', 'Metro Manila'),
          (3, '', 'Quezon City', 'Metro Manila');

        INSERT INTO properties (id, landlord_id, address_id, title, description, price, status, listing_moderation_status)
        VALUES
          (10, 3, 1, 'Pine House', 'Near campus', 5000, 'available', 'published'),
          (11, 3, 2, 'Oak Studio', 'Near train', 5200, 'available', 'published'),
          (12, 3, 3, 'Maple Room', '', 4800, 'available', 'published');

        INSERT INTO property_photos (property_id, photo_url, is_cover, display_order)
        VALUES (11, '/uploads/oak.jpg', true, 0);
      `);

      const response = await app.request(
        'http://localhost/api/rooms/similar?id=10&limit=99',
        {},
        createRoomsEnv(db)
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body).toEqual({
        data: [
          {
            id: 11,
            title: 'Oak Studio',
            description: 'Near train',
            price: 5200,
            address: '456 Rizal Ave',
            city: 'Manila',
            province: 'Metro Manila',
            rating: 0,
            reviewCount: 0,
            coverImage: '/uploads/oak.jpg',
          },
          {
            id: 12,
            title: 'Maple Room',
            description: '',
            price: 4800,
            address: '',
            city: 'Quezon City',
            province: 'Metro Manila',
            rating: 0,
            reviewCount: 0,
            coverImage: '/assets/images/placeholder-room.svg',
          },
        ],
      });
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible similar room errors', async () => {
    const { db, close } = await createTestDb();
    try {
      const env = createRoomsEnv(db);
      const missingIdResponse = await app.request('http://localhost/api/rooms/similar', {}, env);
      const notFoundResponse = await app.request(
        'http://localhost/api/rooms/similar?id=404',
        {},
        env
      );

      expect(missingIdResponse.status).toBe(400);
      expect(await missingIdResponse.json()).toEqual({ error: 'Property ID is required' });

      expect(notFoundResponse.status).toBe(404);
      expect(await notFoundResponse.json()).toEqual({ error: 'Property not found' });
    } finally {
      await close();
    }
  });
});
