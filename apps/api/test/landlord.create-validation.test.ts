import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createLandlordTestDb, createListingPayload, seedPineHouse } from './landlord.fixtures';

describe('landlord property routes', () => {
  it('rejects invalid room payloads before writing anything', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      const tooManyRooms = Array.from({ length: 31 }, (_, index) => ({
        name: `Room ${index + 1}`,
        room_type: 'shared',
        capacity: 2,
        price: 3000,
      }));

      const tooManyResponse = await app.request(
        'http://localhost/api/landlord/listings',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ ...createListingPayload, rooms: tooManyRooms }),
        },
        env
      );

      expect(tooManyResponse.status).toBe(400);
      expect(await tooManyResponse.json()).toEqual({
        errors: ['A listing can have at most 30 rooms at a time.'],
      });

      const invalidResponse = await app.request(
        'http://localhost/api/landlord/listings',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({
            ...createListingPayload,
            rooms: [
              { name: 'Room 1', room_type: 'penthouse', capacity: 2, price: 3000 },
              { name: 'Room 1', room_type: 'shared', capacity: 11, price: 3000 },
            ],
          }),
        },
        env
      );

      expect(invalidResponse.status).toBe(400);
      expect(await invalidResponse.json()).toEqual({
        errors: [
          'Room 1: room type must be one of apartment_unit, bed_spacer, dormitory, double_room, quad_room, solo_room, triple_room.',
          'Room 1: capacity must be between 1 and 10.',
          'Room 1: room names must be unique within a listing.',
        ],
      });

      // Validation happened before any insert.
      expect(
        Number(
          (await pg.query<{ count: string }>('SELECT COUNT(*) AS count FROM properties')).rows[0]
            .count
        )
      ).toBe(0);
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible listing validation errors', async () => {
    const { env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/listings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ ...createListingPayload, propertyName: '' }),
        },
        env
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        errors: {
          propertyName: 'Name is required',
        },
      });
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible properties create validation errors', async () => {
    const { env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/properties',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ propertyName: 'Missing address' }),
        },
        env
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: 'Missing required fields: propertyName, propertyAddress, propertyPrice',
      });
    } finally {
      await close();
    }
  });

  it('publishing a rejected listing asks for another review (D11/R8)', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      await seedPineHouse(pg, { moderationStatus: 'rejected' });

      const response = await app.request(
        'http://localhost/api/landlord/listings/10',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ status: 'available' }),
        },
        env
      );

      expect(response.status).toBe(200);
      const row = (
        await pg.query<{ listing_moderation_status: string }>(
          'SELECT listing_moderation_status FROM properties WHERE id = 10'
        )
      ).rows[0];
      expect(row.listing_moderation_status).toBe('pending_review');
    } finally {
      await close();
    }
  });

  it('a save on an approved listing never touches moderation (D11)', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      await seedPineHouse(pg, { moderationStatus: 'published' });

      const response = await app.request(
        'http://localhost/api/landlord/listings/10',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ status: 'available' }),
        },
        env
      );

      expect(response.status).toBe(200);
      const row = (
        await pg.query<{ listing_moderation_status: string }>(
          'SELECT listing_moderation_status FROM properties WHERE id = 10'
        )
      ).rows[0];
      expect(row.listing_moderation_status).toBe('published');
    } finally {
      await close();
    }
  });

  it('requires a landlord role for listing creation', async () => {
    const { env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/listings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify(createListingPayload),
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
