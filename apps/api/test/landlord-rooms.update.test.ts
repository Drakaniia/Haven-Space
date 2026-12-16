import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createRoomsTestDb } from './landlord-rooms.fixtures';

describe('landlord room routes', () => {
  it('updates a landlord room status and fields', async () => {
    const { env, close } = await createRoomsTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/rooms?id=11',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ status: 'maintenance', price: '4800' }),
        },
        env
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        success: boolean;
        message: string;
        data: Record<string, unknown>;
      };
      expect(body.success).toBe(true);
      expect(body.message).toBe('Room updated successfully');
      expect(body.data).toMatchObject({
        id: 11,
        property_id: 10,
        room_number: 'A1',
        room_type: 'single',
        floor_number: null,
        description: 'Sunny room',
        price: 4800,
        deposit: 500,
        advance_payment: null,
        status: 'maintenance',
        capacity: 1,
        occupied: 0,
        free_slots: 1,
        size: 12.5,
        cover_photo: null,
        photos: [],
        tenant: null,
      });
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible room update errors', async () => {
    const { env, close } = await createRoomsTestDb();

    try {
      const missingResponse = await app.request(
        'http://localhost/api/landlord/rooms',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ status: 'maintenance' }),
        },
        env
      );

      expect(missingResponse.status).toBe(400);
      expect(await missingResponse.json()).toEqual({ error: 'Room id is required' });

      const duplicateResponse = await app.request(
        'http://localhost/api/landlord/rooms?id=11',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ room_number: 'B1' }),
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

  it('soft deletes a landlord room', async () => {
    const { pg, env, close } = await createRoomsTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/rooms?id=11',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '3' },
        },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        message: 'Room deleted successfully',
      });

      const roomRow = (
        await pg.query<{ status: string; deleted_at: string | null }>(
          'SELECT status, deleted_at FROM rooms WHERE id = 11'
        )
      ).rows[0];
      expect(roomRow.status).toBe('deleted');
      expect(roomRow.deleted_at).not.toBeNull();
    } finally {
      await close();
    }
  });
});
