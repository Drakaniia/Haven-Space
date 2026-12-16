import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import {
  createSequenceEnv,
  formDataWithRoomPhoto,
  landlordUser,
  roomPhotos,
} from './landlord-rooms.fixtures';

describe('landlord room routes', () => {
  it('uploads room photos through UploadThing and records returned URLs', async () => {
    const capturedBinds: unknown[][] = [];
    const uploaded: { names: string[]; metadata?: Record<string, unknown> }[] = [];
    const response = await app.request(
      'http://localhost/api/landlord/rooms/11/photos',
      {
        method: 'POST',
        headers: { 'X-User-ID': '3' },
        body: formDataWithRoomPhoto('roomPhotos[]', 'front.jpg'),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: { id: 11, property_id: 10, room_number: 'A1' } },
          { first: { photo_count: 0, max_order: -1 } },
          { run: { success: true, meta: { last_row_id: 201, changes: 1 }, results: [] } },
        ],
        capturedBinds,
        async (files, metadata) => {
          uploaded.push({ names: files.map(file => file.name), metadata });

          return [
            {
              data: {
                key: 'room-front-key',
                name: 'front.jpg',
                size: 11,
                ufsUrl: 'https://utfs.io/f/room-front-key',
              },
              error: null,
            },
          ];
        }
      )
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      success: true,
      message: '1 photo(s) uploaded successfully',
      data: {
        photos: [
          {
            id: 201,
            photo_url: 'https://utfs.io/f/room-front-key',
            is_cover: true,
            display_order: 0,
          },
        ],
        errors: [],
      },
    });
    expect(uploaded).toEqual([
      {
        names: ['front.jpg'],
        metadata: {
          landlordId: 3,
          propertyId: 10,
          roomId: 11,
          route: 'landlord-room-photos',
        },
      },
    ]);
    expect(capturedBinds).toEqual([
      [3],
      [11, 3, 3],
      [11],
      [11, 'https://utfs.io/f/room-front-key', 1, 0],
    ]);
  });

  it('appends uploaded room photos after existing display order', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/rooms/11/photos',
      {
        method: 'POST',
        headers: { 'X-User-ID': '3' },
        body: formDataWithRoomPhoto('roomPhotos', 'side.png', 'image/png'),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: { id: 11, property_id: 10, room_number: 'A1' } },
          { first: { photo_count: 2, max_order: 2 } },
          { run: { success: true, meta: { last_row_id: 202, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      success: true,
      message: '1 photo(s) uploaded successfully',
      data: {
        photos: [
          {
            id: 202,
            photo_url: 'https://utfs.io/f/key-side.png',
            is_cover: false,
            display_order: 3,
          },
        ],
        errors: [],
      },
    });
    expect(capturedBinds).toEqual([
      [3],
      [11, 3, 3],
      [11],
      [11, 'https://utfs.io/f/key-side.png', 0, 3],
    ]);
  });

  it('returns PHP-compatible room photo validation errors', async () => {
    const noPhotos = await app.request(
      'http://localhost/api/landlord/rooms/11/photos',
      {
        method: 'POST',
        headers: { 'X-User-ID': '3' },
        body: new FormData(),
      },
      createSequenceEnv([{ first: landlordUser }, { first: { id: 11, property_id: 10 } }])
    );

    expect(noPhotos.status).toBe(400);
    expect(await noPhotos.json()).toEqual({
      error: 'No photos provided (field name: roomPhotos[])',
    });

    const invalidType = await app.request(
      'http://localhost/api/landlord/rooms/11/photos',
      {
        method: 'POST',
        headers: { 'X-User-ID': '3' },
        body: formDataWithRoomPhoto('roomPhotos[]', 'notes.gif', 'image/gif'),
      },
      createSequenceEnv([{ first: landlordUser }, { first: { id: 11, property_id: 10 } }])
    );

    expect(invalidType.status).toBe(400);
    expect(await invalidType.json()).toEqual({
      error: 'No photos were saved. Check file types (jpg/png/webp) and sizes (max 5 MB).',
      errors: ['File notes.gif: unsupported type (allowed: jpg, png, webp)'],
    });
  });

  it('returns UploadThing room photo failures without recording rows', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/rooms/11/photos',
      {
        method: 'POST',
        headers: { 'X-User-ID': '3' },
        body: formDataWithRoomPhoto('roomPhotos[]', 'front.jpg'),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: { id: 11, property_id: 10, room_number: 'A1' } },
          { first: { photo_count: 0, max_order: -1 } },
        ],
        capturedBinds,
        async () => [{ data: null, error: { message: 'UploadThing rejected the room photo' } }]
      )
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'No photos were saved. Check file types (jpg/png/webp) and sizes (max 5 MB).',
      errors: ['File front.jpg: UploadThing rejected the room photo'],
    });
    expect(capturedBinds).toEqual([[3], [11, 3, 3], [11]]);
  });

  it('requires room ownership for room photo uploads', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/rooms/404/photos',
      {
        method: 'POST',
        headers: { 'X-User-ID': '3' },
        body: formDataWithRoomPhoto('roomPhotos[]', 'front.jpg'),
      },
      createSequenceEnv([{ first: landlordUser }, { first: null }])
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Room not found or access denied' });
  });
});
