import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createRoomsTestDb, formDataWithRoomPhoto } from './landlord-rooms.fixtures';

describe('landlord room routes', () => {
  it('uploads room photos through UploadThing and records returned URLs', async () => {
    const uploaded: { names: string[]; metadata?: Record<string, unknown> }[] = [];
    const { pg, env, close } = await createRoomsTestDb({
      uploadFiles: async (files, metadata) => {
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
      },
    });

    try {
      const response = await app.request(
        'http://localhost/api/landlord/rooms/11/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: formDataWithRoomPhoto('roomPhotos[]', 'front.jpg'),
        },
        env
      );

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        success: boolean;
        message: string;
        data: { photos: Array<Record<string, unknown>>; errors: string[] };
      };
      expect(body.success).toBe(true);
      expect(body.message).toBe('1 photo(s) uploaded successfully');
      expect(body.data.errors).toEqual([]);
      expect(body.data.photos).toHaveLength(1);
      expect(body.data.photos[0]).toMatchObject({
        photo_url: 'https://utfs.io/f/room-front-key',
        is_cover: true,
        display_order: 0,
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

      const rows = (
        await pg.query(
          'SELECT room_id, photo_url, is_cover, display_order FROM room_photos WHERE room_id = 11'
        )
      ).rows;
      expect(rows).toEqual([
        {
          room_id: 11,
          photo_url: 'https://utfs.io/f/room-front-key',
          is_cover: true,
          display_order: 0,
        },
      ]);
    } finally {
      await close();
    }
  });

  it('appends uploaded room photos after existing display order', async () => {
    const { pg, env, close } = await createRoomsTestDb();

    try {
      await pg.exec(`
        INSERT INTO room_photos (room_id, photo_url, is_cover, display_order)
        VALUES
          (11, 'https://utfs.io/f/existing-0', true, 0),
          (11, 'https://utfs.io/f/existing-2', false, 2);
      `);

      const response = await app.request(
        'http://localhost/api/landlord/rooms/11/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: formDataWithRoomPhoto('roomPhotos', 'side.png', 'image/png'),
        },
        env
      );

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        success: boolean;
        message: string;
        data: { photos: Array<Record<string, unknown>>; errors: string[] };
      };
      expect(body.success).toBe(true);
      expect(body.message).toBe('1 photo(s) uploaded successfully');
      expect(body.data.errors).toEqual([]);
      expect(body.data.photos[0]).toMatchObject({
        photo_url: 'https://utfs.io/f/key-side.png',
        is_cover: false,
        display_order: 3,
      });
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible room photo validation errors', async () => {
    const { env, close } = await createRoomsTestDb();

    try {
      const noPhotos = await app.request(
        'http://localhost/api/landlord/rooms/11/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: new FormData(),
        },
        env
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
        env
      );

      expect(invalidType.status).toBe(400);
      expect(await invalidType.json()).toEqual({
        error: 'No photos were saved. Check file types (jpg/png/webp) and sizes (max 5 MB).',
        errors: ['File notes.gif: unsupported type (allowed: jpg, png, webp)'],
      });
    } finally {
      await close();
    }
  });

  it('returns UploadThing room photo failures without recording rows', async () => {
    const { pg, env, close } = await createRoomsTestDb({
      uploadFiles: async () => [
        { data: null, error: { message: 'UploadThing rejected the room photo' } },
      ],
    });

    try {
      const response = await app.request(
        'http://localhost/api/landlord/rooms/11/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: formDataWithRoomPhoto('roomPhotos[]', 'front.jpg'),
        },
        env
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: 'No photos were saved. Check file types (jpg/png/webp) and sizes (max 5 MB).',
        errors: ['File front.jpg: UploadThing rejected the room photo'],
      });
      expect(
        Number(
          (await pg.query<{ count: string }>('SELECT COUNT(*) AS count FROM room_photos')).rows[0]
            .count
        )
      ).toBe(0);
    } finally {
      await close();
    }
  });

  it('requires room ownership for room photo uploads', async () => {
    const { env, close } = await createRoomsTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/rooms/404/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: formDataWithRoomPhoto('roomPhotos[]', 'front.jpg'),
        },
        env
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'Room not found or access denied' });
    } finally {
      await close();
    }
  });
});
