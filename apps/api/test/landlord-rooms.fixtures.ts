import type { Env, UploadThingDeleteFiles, UploadThingUploadFiles } from '../src/env';
import type {
  LandlordRoomPhotoRow,
  LandlordRoomPropertyRow,
  LandlordRoomRow,
} from '../src/features/landlord/repositories/landlord-rooms';

interface D1Response {
  first?: unknown;
  all?: unknown[];
  run?: unknown;
}

function createSequenceDb(responses: D1Response[], capturedBinds: unknown[][] = []): D1Database {
  const responseQueue = [...responses];

  return {
    prepare: () =>
      ({
        bind: (...values: unknown[]) => {
          capturedBinds.push(values);
          const response = responseQueue.shift() ?? {};

          return {
            first: async () => response.first ?? null,
            all: async () => ({ results: response.all ?? [] }),
            run: async () =>
              response.run ?? {
                success: true,
                meta: { last_row_id: 0, changes: 0 },
                results: [],
              },
          };
        },
      } as unknown as D1PreparedStatement),
  } as unknown as D1Database;
}

export function createSequenceEnv(
  responses: D1Response[],
  capturedBinds: unknown[][] = [],
  uploadFiles?: UploadThingUploadFiles,
  deleteFiles?: UploadThingDeleteFiles
): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    JWT_SECRET: 'test-secret',
    UPLOADTHING_TOKEN: 'test-token',
    DB: createSequenceDb(responses, capturedBinds),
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

export const landlordUser = {
  id: 3,
  role: 'landlord',
  is_verified: 1,
  email_verified: 1,
  account_status: 'active',
};

export const boarderUser = {
  id: 7,
  role: 'boarder',
  is_verified: 1,
  email_verified: 1,
  account_status: 'active',
};

export const propertyRow: LandlordRoomPropertyRow = {
  id: 10,
  title: 'Pine House',
  status: 'available',
};

export const roomA: LandlordRoomRow = {
  id: 11,
  property_id: 10,
  landlord_id: 3,
  title: 'Room A',
  room_number: 'A1',
  room_type: 'single',
  description: 'Sunny room',
  price: 4500,
  deposit: 500,
  status: 'available',
  capacity: 1,
  occupied: 0,
  size: 12.5,
  created_at: '2026-05-01 10:00:00',
  updated_at: '2026-05-02 10:00:00',
};

export const roomB: LandlordRoomRow = {
  id: 12,
  property_id: 10,
  landlord_id: 3,
  title: 'Room B',
  room_number: 'B1',
  room_type: 'shared',
  description: null,
  price: 5000,
  deposit: 0,
  status: 'occupied',
  capacity: 2,
  occupied: 0,
  size: null,
  created_at: '2026-05-03 10:00:00',
  updated_at: '2026-05-04 10:00:00',
};

export const roomPhotos: LandlordRoomPhotoRow[] = [
  { id: 101, room_id: 11, photo_url: '/storage/rooms/11/cover.jpg', is_cover: 1, display_order: 0 },
  { id: 102, room_id: 11, photo_url: '/storage/rooms/11/side.jpg', is_cover: 0, display_order: 1 },
];
