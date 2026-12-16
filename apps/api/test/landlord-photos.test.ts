import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

import type { Database } from '../src/db';
import type { Env, UploadThingUploadFiles } from '../src/env';
import app from '../src/index';
import { createTestDb } from './pg';

function createEnv(
  db: Database,
  uploadFiles: UploadThingUploadFiles = async files =>
    files.map(file => ({
      data: {
        key: `key-${file.name}`,
        name: file.name,
        size: file.size,
        ufsUrl: `https://utfs.io/f/key-${file.name}`,
      },
      error: null,
    }))
): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    JWT_SECRET: 'test-secret',
    UPLOADTHING_TOKEN: 'test-token',
    TEST_DB: db,
    UPLOADTHING_UPLOAD_FILES: uploadFiles,
  };
}

function formDataWithPhoto(fieldName: string, fileName: string, type = 'image/jpeg'): FormData {
  const formData = new FormData();
  formData.append(fieldName, new File(['photo-bytes'], fileName, { type }));

  return formData;
}

async function seedBase(pg: PGlite): Promise<void> {
  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status)
    VALUES
      (3, 'Lara', 'Landlord', 'lara@example.com', 'landlord', true, true, 'active'),
      (7, 'Bea', 'Boarder', 'boarder@example.com', 'boarder', true, true, 'active');

    INSERT INTO properties (id, landlord_id, title, price, status, listing_moderation_status)
    VALUES (10, 3, 'Pine House', 4500, 'available', 'published');
  `);
}

describe('landlord listing photo routes', () => {
  it('uploads temporary property photos through UploadThing', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedBase(pg);
      const uploaded: { names: string[]; metadata?: Record<string, unknown> }[] = [];
      const response = await app.request(
        'http://localhost/api/landlord/upload-photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: formDataWithPhoto('photos[]', 'temp-front.webp', 'image/webp'),
        },
        createEnv(db, async (files, metadata) => {
          uploaded.push({ names: files.map(file => file.name), metadata });

          return [
            {
              data: {
                key: 'temp-front-key',
                name: 'temp-front.webp',
                size: 11,
                ufsUrl: 'https://utfs.io/f/temp-front-key',
              },
              error: null,
            },
          ];
        })
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        message: 'Photos uploaded successfully',
        data: { urls: ['https://utfs.io/f/temp-front-key'] },
      });
      expect(uploaded).toEqual([
        {
          names: ['temp-front.webp'],
          metadata: {
            landlordId: 3,
            route: 'landlord-temporary-property-photos',
          },
        },
      ]);
    } finally {
      await close();
    }
  });

  it('returns temporary property photo upload validation errors', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedBase(pg);
      const env = createEnv(db);

      const noPhotos = await app.request(
        'http://localhost/api/landlord/upload-photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: new FormData(),
        },
        env
      );

      expect(noPhotos.status).toBe(400);
      expect(await noPhotos.json()).toEqual({ error: 'No photos provided' });

      const invalidType = await app.request(
        'http://localhost/api/landlord/upload-photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: formDataWithPhoto('photos[]', 'notes.txt', 'text/plain'),
        },
        env
      );

      expect(invalidType.status).toBe(400);
      expect(await invalidType.json()).toEqual({ error: 'Failed to upload photos' });
    } finally {
      await close();
    }
  });

  it('uploads property photos through UploadThing and records returned URLs', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedBase(pg);
      const uploaded: { names: string[]; metadata?: Record<string, unknown> }[] = [];
      const response = await app.request(
        'http://localhost/api/landlord/listings/10/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: formDataWithPhoto('propertyPhotos[]', 'front.JPG'),
        },
        createEnv(db, async (files, metadata) => {
          uploaded.push({ names: files.map(file => file.name), metadata });

          return [
            {
              data: {
                key: 'uploadthing-key-front',
                name: 'front.JPG',
                size: 11,
                ufsUrl: 'https://utfs.io/f/uploadthing-key-front',
              },
              error: null,
            },
          ];
        })
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        message: 'Photos uploaded successfully',
        data: { urls: ['https://utfs.io/f/uploadthing-key-front'] },
      });
      expect(uploaded).toEqual([
        {
          names: ['front.JPG'],
          metadata: {
            landlordId: 3,
            propertyId: 10,
            route: 'landlord-listing-photos',
          },
        },
      ]);

      const rows = (
        await pg.query(
          'SELECT property_id, photo_url, is_cover, display_order FROM property_photos WHERE property_id = 10'
        )
      ).rows;
      expect(rows).toEqual([
        {
          property_id: 10,
          photo_url: 'https://utfs.io/f/uploadthing-key-front',
          is_cover: true,
          display_order: 0,
        },
      ]);
    } finally {
      await close();
    }
  });

  it('appends uploaded property photos after existing display order', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedBase(pg);
      await pg.exec(`
        INSERT INTO property_photos (property_id, photo_url, is_cover, display_order)
        VALUES (10, 'https://utfs.io/f/existing', true, 2);
      `);

      const response = await app.request(
        'http://localhost/api/landlord/listings/10/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: formDataWithPhoto('propertyPhotos', 'side.png', 'image/png'),
        },
        createEnv(db)
      );

      expect(response.status).toBe(200);
      const rows = (
        await pg.query(
          'SELECT photo_url, is_cover, display_order FROM property_photos WHERE property_id = 10 ORDER BY display_order ASC'
        )
      ).rows;
      expect(rows).toEqual([
        { photo_url: 'https://utfs.io/f/existing', is_cover: true, display_order: 2 },
        { photo_url: 'https://utfs.io/f/key-side.png', is_cover: false, display_order: 3 },
      ]);
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible upload validation errors', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedBase(pg);
      const env = createEnv(db);

      const noPhotos = await app.request(
        'http://localhost/api/landlord/listings/10/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: new FormData(),
        },
        env
      );

      expect(noPhotos.status).toBe(400);
      expect(await noPhotos.json()).toEqual({ error: 'No photos provided' });

      const invalidType = await app.request(
        'http://localhost/api/landlord/listings/10/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: formDataWithPhoto('propertyPhotos[]', 'notes.txt', 'text/plain'),
        },
        env
      );

      expect(invalidType.status).toBe(400);
      expect(await invalidType.json()).toEqual({
        error: 'Failed to upload photos. Check file types and sizes (max 5 MB, jpg/png/webp/gif).',
      });
    } finally {
      await close();
    }
  });

  it('returns UploadThing failures without recording photo rows', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedBase(pg);
      const response = await app.request(
        'http://localhost/api/landlord/listings/10/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: formDataWithPhoto('propertyPhotos[]', 'front.jpg'),
        },
        createEnv(db, async () => [
          { data: null, error: { message: 'UploadThing rejected the upload' } },
        ])
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'UploadThing rejected the upload' });
      expect(
        Number(
          (await pg.query<{ count: string }>('SELECT COUNT(*) AS count FROM property_photos'))
            .rows[0].count
        )
      ).toBe(0);
    } finally {
      await close();
    }
  });

  it('requires landlord ownership for property photo uploads', async () => {
    const { pg, db, close } = await createTestDb();

    try {
      await seedBase(pg);
      const env = createEnv(db);

      const boarderResponse = await app.request(
        'http://localhost/api/landlord/listings/10/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '7' },
          body: formDataWithPhoto('propertyPhotos[]', 'front.jpg'),
        },
        env
      );

      expect(boarderResponse.status).toBe(403);
      expect(await boarderResponse.json()).toEqual({
        error: 'Forbidden: You do not have permission to access this resource',
      });

      const missingProperty = await app.request(
        'http://localhost/api/landlord/listings/404/photos',
        {
          method: 'POST',
          headers: { 'X-User-ID': '3' },
          body: formDataWithPhoto('propertyPhotos[]', 'front.jpg'),
        },
        env
      );

      expect(missingProperty.status).toBe(403);
      expect(await missingProperty.json()).toEqual({
        error: 'Property not found or access denied',
      });
    } finally {
      await close();
    }
  });
});
