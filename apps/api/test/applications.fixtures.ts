import type { Env } from '../src/env';
import type {
  ApplicationDetailRow,
  ApplicationListRow,
} from '../src/features/applications/repositories/applications';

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

export function createSequenceEnv(responses: D1Response[], capturedBinds: unknown[][] = []): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    JWT_SECRET: 'test-secret',
    DB: createSequenceDb(responses, capturedBinds),
  };
}

export const boarderUser = {
  id: 7,
  role: 'boarder',
  is_verified: 1,
  email_verified: 1,
  account_status: 'active',
};

export const landlordUser = {
  id: 3,
  role: 'landlord',
  is_verified: 1,
  email_verified: 1,
  account_status: 'active',
};

export const boarderApplication: ApplicationListRow = {
  id: 20,
  boarder_id: 7,
  landlord_id: 3,
  room_id: 100,
  message: 'I am interested.',
  status: 'pending',
  payment_method: null,
  confirmed_at: null,
  created_at: '2026-05-01 10:00:00',
  updated_at: '2026-05-01 10:00:00',
  deleted_at: null,
  room_title: 'Single Room',
  room_price: 5000,
  property_title: 'Pine House',
  property_address: '123 Mabini St, Manila, Metro Manila',
  property_id: 10,
  first_name: 'Ana',
  last_name: 'Reyes',
  landlord_email: 'ana@example.com',
};

export const landlordApplication: ApplicationListRow = {
  ...boarderApplication,
  first_name: 'Bo',
  last_name: 'Arce',
  email: 'bo@example.com',
};

export const applicationDetail: ApplicationDetailRow = {
  id: 20,
  boarder_id: 7,
  landlord_id: 3,
  room_id: 100,
  message: 'I am interested.',
  status: 'pending',
  payment_method: null,
  confirmed_at: null,
  created_at: '2026-05-01 10:00:00',
  updated_at: '2026-05-01 10:00:00',
  deleted_at: null,
  room_title: 'Single Room',
  room_price: 5000,
  property_title: 'Pine House',
  property_address: '123 Mabini St, Manila, Metro Manila',
  property_description: 'Near campus',
  latitude: 14.5995,
  longitude: 120.9842,
  property_id: 10,
  boarder_first_name: 'Bo',
  boarder_last_name: 'Arce',
  boarder_email: 'bo@example.com',
  boarder_avatar: null,
  landlord_first_name: 'Ana',
  landlord_last_name: 'Reyes',
  landlord_email: 'ana@example.com',
  landlord_avatar: null,
};
