import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createRoomsTestDb } from './landlord-rooms.fixtures';

describe('landlord room routes', () => {
  it('returns landlord rooms with the PHP response shape and alias', async () => {
    const { env, close } = await createRoomsTestDb({ withPhotos: true });

    try {
      const response = await app.request(
        'http://localhost/api/landlord/rooms?propertyId=10',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        data: { property: Record<string, unknown>; rooms: Array<Record<string, unknown>> };
      };
      expect(body.data.property).toEqual({
        id: 10,
        name: 'Pine House',
        status: 'available',
        total_rooms: 2,
        occupied_rooms: 1,
      });
      expect(body.data.rooms).toHaveLength(2);
      expect(body.data.rooms[0]).toMatchObject({
        id: 11,
        property_id: 10,
        room_number: 'A1',
        room_type: 'single',
        floor_number: null,
        description: 'Sunny room',
        price: 4500,
        deposit: 500,
        advance_payment: null,
        status: 'available',
        capacity: 1,
        occupied: 0,
        free_slots: 1,
        size: 12.5,
        cover_photo: '/storage/rooms/11/cover.jpg',
        photos: [
          {
            id: 101,
            photo_url: '/storage/rooms/11/cover.jpg',
            is_cover: true,
            display_order: 0,
          },
          {
            id: 102,
            photo_url: '/storage/rooms/11/side.jpg',
            is_cover: false,
            display_order: 1,
          },
        ],
        tenant: null,
      });
      expect(body.data.rooms[1]).toMatchObject({
        id: 12,
        property_id: 10,
        room_number: 'B1',
        room_type: 'shared',
        floor_number: null,
        description: null,
        price: 5000,
        deposit: 0,
        advance_payment: null,
        status: 'occupied',
        capacity: 2,
        occupied: 0,
        free_slots: 2,
        size: null,
        cover_photo: null,
        photos: [],
        tenant: null,
      });
    } finally {
      await close();
    }
  });

  it('returns a single landlord room', async () => {
    const { env, close } = await createRoomsTestDb({ withPhotos: true });

    try {
      const response = await app.request(
        'http://localhost/api/landlord/rooms?propertyId=10&id=11',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as { data: Record<string, unknown> };
      expect(body.data).toMatchObject({
        id: 11,
        property_id: 10,
        room_number: 'A1',
        room_type: 'single',
        floor_number: null,
        description: 'Sunny room',
        price: 4500,
        deposit: 500,
        advance_payment: null,
        status: 'available',
        capacity: 1,
        occupied: 0,
        free_slots: 1,
        size: 12.5,
        cover_photo: '/storage/rooms/11/cover.jpg',
        photos: [
          {
            id: 101,
            photo_url: '/storage/rooms/11/cover.jpg',
            is_cover: true,
            display_order: 0,
          },
          {
            id: 102,
            photo_url: '/storage/rooms/11/side.jpg',
            is_cover: false,
            display_order: 1,
          },
        ],
        tenant: null,
      });
    } finally {
      await close();
    }
  });

  it('creates a landlord room with the PHP response shape', async () => {
    const { env, close } = await createRoomsTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/rooms',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({
            property_id: 10,
            room_number: 'A3',
            room_type: 'single',
            price: '4700',
            deposit: '700',
            status: 'available',
            capacity: 1,
            description: 'New room',
            size: '13.5',
          }),
        },
        env
      );

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        success: boolean;
        message: string;
        data: Record<string, unknown>;
      };
      expect(body.success).toBe(true);
      expect(body.message).toBe('Room created successfully');
      expect(body.data).toMatchObject({
        property_id: 10,
        room_number: 'A3',
        // The API normalizes the legacy 'single' value on write.
        room_type: 'private',
        floor_number: null,
        description: 'New room',
        price: 4700,
        deposit: 700,
        advance_payment: null,
        status: 'available',
        capacity: 1,
        occupied: 0,
        free_slots: 1,
        size: 13.5,
        cover_photo: null,
        photos: [],
        tenant: null,
      });
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible room create validation and duplicate errors', async () => {
    const { env, close } = await createRoomsTestDb();

    try {
      const missingResponse = await app.request(
        'http://localhost/api/landlord/rooms',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ property_id: 10, price: 4500 }),
        },
        env
      );

      expect(missingResponse.status).toBe(400);
      expect(await missingResponse.json()).toEqual({ error: 'room_number is required' });

      const duplicateResponse = await app.request(
        'http://localhost/api/landlord/rooms',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ property_id: 10, room_number: 'A1', price: 4500 }),
        },
        env
      );

      expect(duplicateResponse.status).toBe(409);
      expect(await duplicateResponse.json()).toEqual({
        error: 'A room with this number already exists in this property',
      });
    } finally {
      await close();
    }
  });

  it('requires a landlord role for landlord room routes', async () => {
    const { env, close } = await createRoomsTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/rooms?propertyId=10',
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
