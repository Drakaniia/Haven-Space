import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createLandlordTestDb, seedPineHouse } from './landlord.fixtures';

describe('landlord property routes', () => {
  it('updates a landlord listing with address, amenities, and room expansion', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      await seedPineHouse(pg, { roomsCount: 1 });

      const response = await app.request(
        'http://localhost/api/landlord/listings/10',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({
            name: 'Updated Pine House',
            type: 'apartment',
            gender_preference: 'female',
            description: 'Updated description',
            status: 'inactive',
            address: '456 Rizal Ave',
            city: 'Quezon City',
            province: 'Metro Manila',
            latitude: '14.6',
            longitude: '121.0',
            rules: 'Quiet hours after 10 PM',
            amenities: ['WiFi', 'Kitchen'],
            monthlyPayment: '5200',
            monthlyDeposit: '1500',
            advancePayment: '2 months',
            min_stay: '3-months',
            total_rooms: 3,
            capacity: 2,
          }),
        },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        message: 'Listing updated successfully',
        data: { id: 10 },
      });

      const prop = (await pg.query('SELECT * FROM properties WHERE id = 10')).rows[0] as Record<
        string,
        unknown
      >;
      expect(prop).toMatchObject({
        title: 'Updated Pine House',
        description: 'Updated description',
        price: 5200,
        deposit: 1500,
        advance: '2 months',
        min_stay: '3 months',
        property_rules: 'Quiet hours after 10 PM',
        property_type: 'apartment',
        gender_preference: 'female',
        status: 'hidden',
      });

      const addr = (await pg.query('SELECT * FROM addresses WHERE id = 100')).rows[0] as Record<
        string,
        unknown
      >;
      expect(addr).toMatchObject({
        address_line_1: '456 Rizal Ave',
        city: 'Quezon City',
        province: 'Metro Manila',
        latitude: 14.6,
        longitude: 121,
      });

      const amenityRows = (
        await pg.query<{ amenity_name: string }>(
          'SELECT amenity_name FROM amenities WHERE property_id = 10 ORDER BY amenity_name ASC'
        )
      ).rows;
      expect(amenityRows.map(r => r.amenity_name)).toEqual(['Kitchen', 'WiFi']);

      const roomRows = (
        await pg.query(
          'SELECT * FROM rooms WHERE property_id = 10 AND deleted_at IS NULL ORDER BY id ASC'
        )
      ).rows as Array<Record<string, unknown>>;
      expect(roomRows).toHaveLength(3);
      expect(
        roomRows.every(r => r.capacity === 2 && r.room_type === 'shared' && r.price === 5200)
      ).toBe(true);
    } finally {
      await close();
    }
  });

  it('shrinks landlord listing rooms when the requested room count is lower', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      await seedPineHouse(pg, { withAddress: false, roomsCount: 3 });

      const response = await app.request(
        'http://localhost/api/landlord/listings/10',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({
            id: 10,
            total_rooms: 1,
            capacity: 1,
          }),
        },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        message: 'Listing updated successfully',
        data: { id: 10 },
      });

      const activeRooms = (
        await pg.query<{ id: number; capacity: number; room_type: string; price: number }>(
          'SELECT id, capacity, room_type, price FROM rooms WHERE property_id = 10 AND deleted_at IS NULL'
        )
      ).rows;
      expect(activeRooms).toHaveLength(1);
      expect(activeRooms[0]).toMatchObject({
        id: 31,
        capacity: 1,
        room_type: 'private',
        price: 4500,
      });
    } finally {
      await close();
    }
  });

  it('updates listing photo order, inserts new photo URLs, and deletes removed photos', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      await seedPineHouse(pg, { withPhotos: false });
      await pg.exec(`
        INSERT INTO property_photos (property_id, photo_url, is_cover, display_order)
        VALUES
          (10, 'https://utfs.io/f/removed-key', true, 0),
          (10, 'https://utfs.io/f/existing-cover-key', false, 1);
      `);

      const response = await app.request(
        'http://localhost/api/landlord/listings/10',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({
            photos: ['https://utfs.io/f/existing-cover-key', 'https://utfs.io/f/new-side-key'],
            photos_to_delete: ['https://utfs.io/f/removed-key'],
          }),
        },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        message: 'Listing updated successfully',
        data: { id: 10 },
      });

      const photoRows = (
        await pg.query<{ photo_url: string; is_cover: boolean; display_order: number }>(
          'SELECT photo_url, is_cover, display_order FROM property_photos WHERE property_id = 10 ORDER BY display_order ASC'
        )
      ).rows;
      expect(photoRows).toEqual([
        { photo_url: 'https://utfs.io/f/existing-cover-key', is_cover: true, display_order: 0 },
        { photo_url: 'https://utfs.io/f/new-side-key', is_cover: false, display_order: 1 },
      ]);
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible update errors for missing or inaccessible listings', async () => {
    const { env, close } = await createLandlordTestDb();

    try {
      const missingIdResponse = await app.request(
        'http://localhost/api/landlord/listings/not-a-number',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({}),
        },
        env
      );

      expect(missingIdResponse.status).toBe(400);
      expect(await missingIdResponse.json()).toEqual({ error: 'Property ID is required' });

      const inaccessibleResponse = await app.request(
        'http://localhost/api/landlord/listings/404',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({}),
        },
        env
      );

      expect(inaccessibleResponse.status).toBe(403);
      expect(await inaccessibleResponse.json()).toEqual({
        error: 'Property not found or access denied',
      });
    } finally {
      await close();
    }
  });

  it('requires a landlord role for listing updates', async () => {
    const { env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/listings/10',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ id: 10 }),
        },
        env
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: 'Forbidden: You do not have permission to access this resource',
      });
    } finally {
      await close();
    }
  });
});
