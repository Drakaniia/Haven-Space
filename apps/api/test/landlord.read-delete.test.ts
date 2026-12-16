import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createLandlordTestDb, seedPineHouse } from './landlord.fixtures';

describe('landlord property routes', () => {
  it('returns landlord properties with the PHP response shape and alias', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      await seedPineHouse(pg, {
        withLandlordProfile: true,
        roomsCount: 2,
        withOccupiedRoom: true,
        withPendingApplications: 3,
      });

      const response = await app.request(
        'http://localhost/api/landlord/properties',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        data: { properties: Array<Record<string, unknown>>; total_count: number };
      };
      expect(body.data.total_count).toBe(1);
      expect(body.data.properties[0]).toMatchObject({
        id: 10,
        name: 'Pine House',
        type: 'apartment',
        description: 'Near campus',
        address: '123 Mabini St',
        latitude: 14.5995,
        longitude: 120.9842,
        city: 'Manila',
        province: 'Metro Manila',
        price: 4500,
        status: 'available',
        listing_moderation_status: 'published',
        role: 'owner',
        total_rooms: 2,
        occupied_rooms: 1,
        monthly_revenue: 5000,
        amenities: ['Laundry', 'WiFi'],
        photos: ['/storage/properties/10/cover.jpg', '/uploads/side.jpg'],
        pending_applications: 3,
        shared_landlord_count: 0,
      });
    } finally {
      await close();
    }
  });

  it('returns an empty landlord property list from the non-php route', async () => {
    const { env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/properties',
        { headers: { 'X-User-ID': '3' } },
        env
      );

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

  it('returns single landlord property detail with amenities and photos', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      await seedPineHouse(pg, {
        roomsCount: 2,
        withOccupiedRoom: true,
      });

      const response = await app.request(
        'http://localhost/api/landlord/properties?id=10',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as { data: Record<string, unknown> };
      expect(body.data).toMatchObject({
        id: 10,
        name: 'Pine House',
        type: 'boarding-house',
        gender_preference: 'any',
        description: 'Near campus',
        address: '123 Mabini St',
        latitude: 14.5995,
        longitude: 120.9842,
        city: 'Manila',
        province: 'Metro Manila',
        price: 4500,
        deposit: 1000,
        capacity: '',
        min_stay: '6 months',
        availability: 'available-now',
        status: 'available',
        listing_moderation_status: 'published',
        role: 'owner',
        total_rooms: 2,
        rooms: 2,
        occupied_rooms: 1,
        amenities: ['Laundry', 'WiFi'],
        photos: ['/storage/properties/10/cover.jpg', '/uploads/side.jpg'],
        rules: 'No smoking',
        monthlyPayment: 4500,
        monthlyDeposit: 1000,
        advancePayment: '1 month',
        authorized_landlords: [],
      });
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible landlord property not found behavior', async () => {
    const { env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/properties?id=404',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'Property not found' });
    } finally {
      await close();
    }
  });

  it('soft deletes a landlord property and its rooms with the PHP response shape', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      await seedPineHouse(pg, { roomsCount: 2 });

      const response = await app.request(
        'http://localhost/api/landlord/properties?id=10',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '3' },
        },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        message: 'Property deleted successfully',
        data: {
          property_id: 10,
          property_name: 'Pine House',
        },
      });

      const prop = (
        await pg.query<{ status: string; deleted_at: string | null }>(
          'SELECT status, deleted_at FROM properties WHERE id = 10'
        )
      ).rows[0];
      expect(prop.status).toBe('deleted');
      expect(prop.deleted_at).not.toBeNull();

      const activeRooms = Number(
        (
          await pg.query<{ count: string }>(
            'SELECT COUNT(*) AS count FROM rooms WHERE property_id = 10 AND deleted_at IS NULL'
          )
        ).rows[0].count
      );
      expect(activeRooms).toBe(0);
    } finally {
      await close();
    }
  });

  it('requires a property ID for landlord property deletion', async () => {
    const { env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/properties',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '3' },
        },
        env
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'Property ID is required' });
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible delete not found or access denied behavior', async () => {
    const { env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/properties?id=404',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '3' },
        },
        env
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'Property not found or access denied' });
    } finally {
      await close();
    }
  });

  it('requires a landlord role for landlord property deletion', async () => {
    const { env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/properties?id=10',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '7' },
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

  it('requires a landlord role for landlord properties', async () => {
    const { env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/properties',
        { headers: { 'X-User-ID': '7' } },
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
