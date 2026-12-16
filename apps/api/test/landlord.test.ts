import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createLandlordTestDb, createListingPayload } from './landlord.fixtures';

describe('landlord property routes', () => {
  it('creates a landlord listing with rooms and amenities', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/listings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify(createListingPayload),
        },
        env
      );

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        message: string;
        data: { id: number; title: string; status: string; room_ids: number[] };
      };
      expect(body.message).toBe('Listing created successfully');
      expect(body.data.title).toBe('Pine House');
      // A new listing is a draft (`edit-listing-property-info` D4/R14).
      expect(body.data.status).toBe('draft');
      expect(body.data.room_ids).toHaveLength(2);

      const prop = (await pg.query('SELECT * FROM properties WHERE id = $1', [body.data.id]))
        .rows[0] as Record<string, unknown>;
      expect(prop).toMatchObject({
        landlord_id: 3,
        title: 'Pine House',
        property_type: 'apartment',
        description: 'Near campus',
        price: 4500,
        deposit: 1000,
        advance: '1 month',
        min_stay: '1 month or longer',
        house_rules: [],
        gender_preference: 'any',
        property_rules: 'No smoking',
        status: 'draft',
        listing_moderation_status: 'pending_review',
      });

      const addr = (await pg.query('SELECT * FROM addresses WHERE id = $1', [prop.address_id]))
        .rows[0] as Record<string, unknown>;
      expect(addr).toMatchObject({
        address_line_1: '123 Mabini St',
        city: 'Manila',
        province: 'Metro Manila',
        latitude: 14.5995,
        longitude: 120.9842,
      });

      const roomRows = (
        await pg.query('SELECT * FROM rooms WHERE property_id = $1 ORDER BY id ASC', [body.data.id])
      ).rows as Array<Record<string, unknown>>;
      expect(roomRows).toHaveLength(2);
      // Legacy 'single' is normalized on write; every room also carries size and occupied count.
      expect(roomRows[0]).toMatchObject({
        id: body.data.room_ids[0],
        title: 'Room A',
        room_number: 'Room A',
        room_type: 'private',
        price: 4500,
        deposit: 1000,
        capacity: 1,
        size: 0,
        occupied: 0,
        status: 'available',
      });
      expect(roomRows[1]).toMatchObject({
        id: body.data.room_ids[1],
        title: 'Room B',
        room_number: 'Room B',
        room_type: 'double_room',
        price: 4500,
        deposit: 1000,
        capacity: 2,
        size: 0,
        occupied: 0,
        status: 'available',
      });

      const amenityRows = (
        await pg.query<{ amenity_name: string }>(
          'SELECT amenity_name FROM amenities WHERE property_id = $1 ORDER BY amenity_name ASC',
          [body.data.id]
        )
      ).rows;
      expect(amenityRows.map(r => r.amenity_name)).toEqual(['Laundry', 'WiFi']);
    } finally {
      await close();
    }
  });

  it('creates a property through the PHP properties alias', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/properties',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({
            propertyName: 'Draft Pine House',
            propertyDescription: 'Published from draft',
            propertyAddress: '789 Luna St',
            propertyCity: 'Cebu City',
            propertyProvince: 'Cebu',
            propertyLatitude: '10.3157',
            propertyLongitude: '123.8854',
            propertyPrice: '6200',
            propertyStatus: 'available',
            amenities: ['WiFi', 'Study Area'],
          }),
        },
        env
      );

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        success: boolean;
        data: { property_id: number; message: string };
      };
      expect(body.success).toBe(true);
      expect(body.data.message).toBe('Property created successfully');

      const prop = (
        await pg.query('SELECT * FROM properties WHERE id = $1', [body.data.property_id])
      ).rows[0] as Record<string, unknown>;
      expect(prop).toMatchObject({
        landlord_id: 3,
        title: 'Draft Pine House',
        description: 'Published from draft',
        price: 6200,
        status: 'available',
      });

      const addr = (await pg.query('SELECT * FROM addresses WHERE id = $1', [prop.address_id]))
        .rows[0] as Record<string, unknown>;
      expect(addr).toMatchObject({
        address_line_1: '789 Luna St',
        city: 'Cebu City',
        province: 'Cebu',
        latitude: 10.3157,
        longitude: 123.8854,
      });

      const amenityRows = (
        await pg.query<{ amenity_name: string }>(
          'SELECT amenity_name FROM amenities WHERE property_id = $1 ORDER BY amenity_name ASC',
          [body.data.property_id]
        )
      ).rows;
      expect(amenityRows.map(r => r.amenity_name)).toEqual(['Study Area', 'WiFi']);
    } finally {
      await close();
    }
  });

  it('creates fallback rooms when custom room data is absent', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/listings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ ...createListingPayload, rooms: [] }),
        },
        env
      );

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        message: string;
        data: { id: number; title: string; status: string; room_ids: number[] };
      };
      expect(body.data.status).toBe('draft');
      expect(body.data.room_ids).toHaveLength(2);

      const roomRows = (
        await pg.query('SELECT * FROM rooms WHERE property_id = $1 ORDER BY id ASC', [body.data.id])
      ).rows as Array<Record<string, unknown>>;
      expect(roomRows[0]).toMatchObject({
        title: 'Shared Room (2 persons) - Room 1',
        room_number: 'Room 1',
        room_type: 'double_room',
        price: 4500,
        deposit: 1000,
        capacity: 2,
        status: 'available',
      });
      expect(roomRows[1]).toMatchObject({
        title: 'Shared Room (2 persons) - Room 2',
        room_number: 'Room 2',
        room_type: 'double_room',
        price: 4500,
        deposit: 1000,
        capacity: 2,
        status: 'available',
      });
    } finally {
      await close();
    }
  });

  it('creates a listing with full per-room details and no minimum stay', async () => {
    const { pg, env, close } = await createLandlordTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/listings',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({
            ...createListingPayload,
            amenities: [],
            rooms: [
              {
                name: 'Private A',
                room_type: 'private',
                capacity: 1,
                price: 3200,
                deposit: 1200,
                size: 12,
                description: 'Sunny corner room',
                status: 'available',
              },
              {
                name: 'Dorm B',
                room_type: 'dorm',
                capacity: 6,
                price: 1500,
                deposit: 500,
              },
            ],
          }),
        },
        env
      );

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        message: string;
        data: { id: number; title: string; status: string; room_ids: number[] };
      };
      expect(body.data.room_ids).toHaveLength(2);

      const prop = (await pg.query('SELECT min_stay FROM properties WHERE id = $1', [body.data.id]))
        .rows[0] as { min_stay: string };
      expect(prop.min_stay).toBe('1 month or longer');

      const roomRows = (
        await pg.query('SELECT * FROM rooms WHERE property_id = $1 ORDER BY id ASC', [body.data.id])
      ).rows as Array<Record<string, unknown>>;
      expect(roomRows[0]).toMatchObject({
        title: 'Private A',
        room_number: 'Private A',
        room_type: 'private',
        price: 3200,
        deposit: 1200,
        capacity: 1,
        size: 12,
        description: 'Sunny corner room',
        status: 'available',
      });
      expect(roomRows[1]).toMatchObject({
        title: 'Dorm B',
        room_number: 'Dorm B',
        room_type: 'dorm',
        price: 1500,
        deposit: 500,
        capacity: 6,
        size: 0,
        description: '',
        status: 'available',
      });
    } finally {
      await close();
    }
  });
});
