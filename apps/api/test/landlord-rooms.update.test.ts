import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createSequenceEnv, landlordUser, roomA } from './landlord-rooms.fixtures';

describe('landlord room routes', () => {
  it('updates a landlord room status and fields', async () => {
    const capturedBinds: unknown[][] = [];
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
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: { id: 11, property_id: 10, room_number: 'A1' } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { first: { ...roomA, status: 'maintenance', price: 4800 } },
          { all: [] },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      message: 'Room updated successfully',
      data: {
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
        created_at: '2026-05-01 10:00:00',
        updated_at: '2026-05-02 10:00:00',
      },
    });
    expect(capturedBinds).toEqual([[3], [11, 3, 3], [4800, 'maintenance', 11], [11], [11]]);
  });

  it('returns PHP-compatible room update errors', async () => {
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
      createSequenceEnv([{ first: landlordUser }])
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
      createSequenceEnv([
        { first: landlordUser },
        { first: { id: 11, property_id: 10, room_number: 'A1' } },
        { first: { id: 12 } },
      ])
    );

    expect(duplicateResponse.status).toBe(409);
    expect(await duplicateResponse.json()).toEqual({
      error: 'A room with this number already exists in this property',
    });
  });

  it('soft deletes a landlord room', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/rooms?id=11',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '3' },
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: { id: 11, property_id: 10, room_number: 'A1' } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      message: 'Room deleted successfully',
    });
    expect(capturedBinds).toEqual([[3], [11, 3, 3], [11]]);
  });
});
