import { describe, expect, it } from 'vitest';

import app from '../src/index';
import {
  boarderUser,
  createSequenceEnv,
  landlordUser,
  propertyRow,
  roomA,
  roomB,
  roomPhotos,
} from './landlord-rooms.fixtures';

describe('landlord room routes', () => {
  it('returns landlord rooms with the PHP response shape and  alias', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/rooms?propertyId=10',
      { headers: { 'X-User-ID': '3' } },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: propertyRow },
          { all: [roomA, roomB] },
          { all: roomPhotos },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        property: {
          id: 10,
          name: 'Pine House',
          status: 'available',
          total_rooms: 2,
          occupied_rooms: 1,
        },
        rooms: [
          {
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
            created_at: '2026-05-01 10:00:00',
            updated_at: '2026-05-02 10:00:00',
          },
          {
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
            created_at: '2026-05-03 10:00:00',
            updated_at: '2026-05-04 10:00:00',
          },
        ],
      },
    });
    expect(capturedBinds).toEqual([[3], [10, 3, 3], [10], [11, 12]]);
  });

  it('returns a single landlord room', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/rooms?propertyId=10&id=11',
      { headers: { 'X-User-ID': '3' } },
      createSequenceEnv(
        [{ first: landlordUser }, { first: propertyRow }, { first: roomA }, { all: roomPhotos }],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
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
        created_at: '2026-05-01 10:00:00',
        updated_at: '2026-05-02 10:00:00',
      },
    });
    expect(capturedBinds).toEqual([[3], [10, 3, 3], [11, 10], [11]]);
  });

  it('creates a landlord room with the PHP response shape', async () => {
    const capturedBinds: unknown[][] = [];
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
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: propertyRow },
          { first: null },
          { run: { success: true, meta: { last_row_id: 13, changes: 1 }, results: [] } },
          {
            first: {
              ...roomA,
              id: 13,
              room_number: 'A3',
              // The API normalizes the legacy 'single' value on write.
              room_type: 'private',
              title: 'A3',
              price: 4700,
              deposit: 700,
              description: 'New room',
              size: 13.5,
            },
          },
          { all: [] },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      success: true,
      message: 'Room created successfully',
      data: {
        id: 13,
        property_id: 10,
        room_number: 'A3',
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
        created_at: '2026-05-01 10:00:00',
        updated_at: '2026-05-02 10:00:00',
      },
    });
    expect(capturedBinds).toEqual([
      [3],
      [10, 3, 3],
      [10, 'A3'],
      [10, 3, 'A3', 'A3', 'private', null, 4700, 700, null, 'available', 1, 0, 'New room', 13.5],
      [13],
      [13],
    ]);
  });

  it('returns PHP-compatible room create validation and duplicate errors', async () => {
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
      createSequenceEnv([{ first: landlordUser }, { first: propertyRow }])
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
      createSequenceEnv([{ first: landlordUser }, { first: propertyRow }, { first: { id: 11 } }])
    );

    expect(duplicateResponse.status).toBe(409);
    expect(await duplicateResponse.json()).toEqual({
      error: 'A room with this number already exists in this property',
    });
  });

  it('requires a landlord role for landlord room routes', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/rooms?propertyId=10',
      { headers: { 'X-User-ID': '7' } },
      createSequenceEnv([{ first: boarderUser }])
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Forbidden: You do not have permission to access this resource',
    });
  });
});
