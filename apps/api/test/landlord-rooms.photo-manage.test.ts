import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import { createSequenceEnv, landlordUser } from './landlord-rooms.fixtures';

describe('landlord room routes', () => {
  it('sets a room photo as cover', async () => {
    const capturedBinds: unknown[][] = [];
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
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: { id: 11, property_id: 10, room_number: 'A1' } },
          {
            first: {
              id: 102,
              room_id: 11,
              photo_url: 'https://utfs.io/f/room-side-key',
              is_cover: 0,
              display_order: 1,
            },
          },
          { run: { success: true, meta: { last_row_id: 0, changes: 2 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      message: 'Cover photo updated',
    });
    expect(capturedBinds).toEqual([[3], [11, 3, 3], [102, 11], [11], [102]]);
  });

  it('returns PHP-compatible room photo cover errors', async () => {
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
      createSequenceEnv([{ first: landlordUser }, { first: { id: 11, property_id: 10 } }])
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
      createSequenceEnv([
        { first: landlordUser },
        { first: { id: 11, property_id: 10 } },
        { first: null },
      ])
    );

    expect(missingPhoto.status).toBe(404);
    expect(await missingPhoto.json()).toEqual({ error: 'Photo not found' });
  });

  it('deletes a non-cover room photo and deletes the UploadThing file when possible', async () => {
    const capturedBinds: unknown[][] = [];
    const deletedKeys: string[][] = [];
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
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: { id: 11, property_id: 10, room_number: 'A1' } },
          {
            first: {
              id: 102,
              room_id: 11,
              photo_url: 'https://utfs.io/f/room-side-key',
              is_cover: 0,
              display_order: 1,
            },
          },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds,
        undefined,
        async keys => {
          deletedKeys.push(keys);
        }
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      message: 'Photo deleted',
    });
    expect(capturedBinds).toEqual([[3], [11, 3, 3], [102, 11], [102]]);
    expect(deletedKeys).toEqual([['room-side-key']]);
  });

  it('promotes the next room photo when deleting the cover photo', async () => {
    const capturedBinds: unknown[][] = [];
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
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: { id: 11, property_id: 10, room_number: 'A1' } },
          {
            first: {
              id: 101,
              room_id: 11,
              photo_url: 'https://utfs.io/f/room-cover-key',
              is_cover: 1,
              display_order: 0,
            },
          },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { first: { id: 102 } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      message: 'Photo deleted',
    });
    expect(capturedBinds).toEqual([[3], [11, 3, 3], [101, 11], [101], [11], [102]]);
  });

  it('returns PHP-compatible room photo delete errors', async () => {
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
      createSequenceEnv([{ first: landlordUser }, { first: { id: 11, property_id: 10 } }])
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
      createSequenceEnv([
        { first: landlordUser },
        { first: { id: 11, property_id: 10 } },
        { first: null },
      ])
    );

    expect(missingPhoto.status).toBe(404);
    expect(await missingPhoto.json()).toEqual({ error: 'Photo not found' });
  });
});
