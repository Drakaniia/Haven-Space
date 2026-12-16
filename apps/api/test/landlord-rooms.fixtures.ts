import type { PGlite } from '@electric-sql/pglite';

import type { Database } from '../src/db';
import type { Env, UploadThingDeleteFiles, UploadThingUploadFiles } from '../src/env';
import { createTestDb, type TestDbContext } from './pg';

export function createRoomsEnv(
  db: Database,
  uploadFiles?: UploadThingUploadFiles,
  deleteFiles?: UploadThingDeleteFiles
): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    JWT_SECRET: 'test-secret',
    UPLOADTHING_TOKEN: 'test-token',
    TEST_DB: db,
    UPLOADTHING_DELETE_FILES: deleteFiles ?? (async () => {}),
    UPLOADTHING_UPLOAD_FILES:
      uploadFiles ??
      (async files =>
        files.map(file => ({
          data: {
            key: `key-${file.name}`,
            name: file.name,
            size: file.size,
            ufsUrl: `https://utfs.io/f/key-${file.name}`,
          },
          error: null,
        }))),
  };
}

export function formDataWithRoomPhoto(
  fieldName: string,
  fileName: string,
  type = 'image/jpeg'
): FormData {
  const formData = new FormData();
  formData.append(fieldName, new File(['photo-bytes'], fileName, { type }));

  return formData;
}

export async function createRoomsTestDb(options?: {
  uploadFiles?: UploadThingUploadFiles;
  deleteFiles?: UploadThingDeleteFiles;
  withPhotos?: boolean;
}): Promise<TestDbContext & { env: Env }> {
  const ctx = await createTestDb();
  await seedRoomsBase(ctx.pg, options?.withPhotos ?? false);
  return {
    ...ctx,
    env: createRoomsEnv(ctx.db, options?.uploadFiles, options?.deleteFiles),
  };
}

async function seedRoomsBase(pg: PGlite, withPhotos: boolean): Promise<void> {
  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status)
    VALUES
      (3, 'Lara', 'Landlord', 'lara@example.com', 'landlord', true, true, 'active'),
      (7, 'Bea', 'Boarder', 'boarder@example.com', 'boarder', true, true, 'active');

    INSERT INTO properties (id, landlord_id, title, price, status, listing_moderation_status)
    VALUES (10, 3, 'Pine House', 4500, 'available', 'published');

    INSERT INTO rooms (
      id, property_id, landlord_id, title, room_number, room_type, description,
      price, deposit, status, capacity, occupied, size, created_at, updated_at
    )
    VALUES
      (11, 10, 3, 'Room A', 'A1', 'single', 'Sunny room', 4500, 500, 'available', 1, 0, 12.5, '2026-05-01 10:00:00+00', '2026-05-02 10:00:00+00'),
      (12, 10, 3, 'Room B', 'B1', 'shared', NULL, 5000, 0, 'occupied', 2, 0, NULL, '2026-05-03 10:00:00+00', '2026-05-04 10:00:00+00');
  `);

  if (withPhotos) {
    await pg.exec(`
      INSERT INTO room_photos (id, room_id, photo_url, is_cover, display_order)
      VALUES
        (101, 11, '/storage/rooms/11/cover.jpg', true, 0),
        (102, 11, '/storage/rooms/11/side.jpg', false, 1);
    `);
  }
}
