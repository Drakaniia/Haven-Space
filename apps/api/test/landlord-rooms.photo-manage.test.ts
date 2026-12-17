import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createRoomsTestDb } from './landlord-rooms.fixtures';

describe('landlord room routes', () => {
  it('sets a room photo as cover', async () => {
    const { pg, env, close } = await createRoomsTestDb({ withPhotos: true });

    try {
      const response = await app.request(
        'http://localhost/api/landlord/rooms/11/photos',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ photo_id: 102 }),
        },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        message: 'Cover photo updated',
      });

      const rows = (
        await pg.query<{ id: number; is_cover: boolean }>(
          'SELECT id, is_cover FROM room_photos WHERE room_id = 11 ORDER BY id ASC'
        )
      ).rows;
      expect(rows).toEqual([
        { id: 101, is_cover: false },
        { id: 102, is_cover: true },
      ]);
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible room photo cover errors', async () => {
    const { env, close } = await createRoomsTestDb({ withPhotos: true });

    try {
      const missingPhotoId = await app.request(
        'http://localhost/api/landlord/rooms/11/photos',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({}),
        },
        env
      );

      expect(missingPhotoId.status).toBe(400);
      expect(await missingPhotoId.json()).toEqual({ error: 'photo_id is required' });

      const missingPhoto = await app.request(
        'http://localhost/api/landlord/rooms/11/photos',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ photo_id: 999 }),
        },
        env
      );

      expect(missingPhoto.status).toBe(404);
      expect(await missingPhoto.json()).toEqual({ error: 'Photo not found' });
    } finally {
      await close();
    }
  });

  it('deletes a non-cover room photo and deletes the stored file when possible', async () => {
    const { pg, env, publicR2, close } = await createRoomsTestDb();

    try {
      await pg.exec(`
        INSERT INTO room_photos (id, room_id, photo_url, is_cover, display_order)
        VALUES
          (101, 11, 'http://localhost/files/public/room-photo/3/cover.jpg', true, 0),
          (102, 11, 'http://localhost/files/public/room-photo/3/side.jpg', false, 1);
      `);

      const response = await app.request(
        'http://localhost/api/landlord/rooms/11/photos',
        {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ photo_id: 102 }),
        },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        message: 'Photo deleted',
      });
      expect(publicR2.deleted).toEqual(['room-photo/3/side.jpg']);

      const rows = (
        await pg.query<{ id: number; is_cover: boolean }>(
          'SELECT id, is_cover FROM room_photos WHERE room_id = 11'
        )
      ).rows;
      expect(rows).toEqual([{ id: 101, is_cover: true }]);
    } finally {
      await close();
    }
  });

  it('promotes the next room photo when deleting the cover photo', async () => {
    const { pg, env, close } = await createRoomsTestDb();

    try {
      await pg.exec(`
        INSERT INTO room_photos (id, room_id, photo_url, is_cover, display_order)
        VALUES
          (101, 11, 'https://utfs.io/f/room-cover-key', true, 0),
          (102, 11, 'https://utfs.io/f/room-side-key', false, 1);
      `);

      const response = await app.request(
        'http://localhost/api/landlord/rooms/11/photos',
        {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ photo_id: 101 }),
        },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        message: 'Photo deleted',
      });

      const rows = (
        await pg.query<{ id: number; is_cover: boolean }>(
          'SELECT id, is_cover FROM room_photos WHERE room_id = 11'
        )
      ).rows;
      expect(rows).toEqual([{ id: 102, is_cover: true }]);
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible room photo delete errors', async () => {
    const { env, close } = await createRoomsTestDb({ withPhotos: true });

    try {
      const missingPhotoId = await app.request(
        'http://localhost/api/landlord/rooms/11/photos',
        {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({}),
        },
        env
      );

      expect(missingPhotoId.status).toBe(400);
      expect(await missingPhotoId.json()).toEqual({ error: 'photo_id is required' });

      const missingPhoto = await app.request(
        'http://localhost/api/landlord/rooms/11/photos',
        {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ photo_id: 999 }),
        },
        env
      );

      expect(missingPhoto.status).toBe(404);
      expect(await missingPhoto.json()).toEqual({ error: 'Photo not found' });
    } finally {
      await close();
    }
  });
});
