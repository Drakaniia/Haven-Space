import type { Env } from '../src/env';
import type { LandlordBoarderRow } from '../src/features/landlord/repositories/landlord-boarders';

export interface D1Response {
  first?: unknown;
  all?: unknown[];
  run?: unknown;
}

export function createSequenceDb(
  responses: D1Response[],
  capturedBinds: unknown[][] = []
): D1Database {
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

export const propertyRow = {
  id: 10,
  title: 'Pine House',
  status: 'available',
};

export const roomRow = {
  id: 11,
  property_id: 10,
  landlord_id: 3,
  title: 'Room 1',
  room_number: 'Room 1',
  room_type: 'single',
  description: '',
  price: 4500,
  deposit: 1000,
  status: 'available',
  capacity: 1,
  size: null,
  created_at: '2026-05-01 09:00:00',
  updated_at: '2026-05-01 09:00:00',
};

export const boarderRow: LandlordBoarderRow = {
  application_id: 20,
  id: 7,
  first_name: 'Bea',
  last_name: 'Santos',
  email: 'bea@example.com',
  phone_number: null,
  avatar_url: null,
  room_id: 11,
  room_title: 'Room 1',
  rent: 4500,
  deposit: 1000,
  move_in_date: '2026-05-01 09:00:00',
  application_message: 'I am interested.',
  leave_request_status: null,
  leave_request_date: null,
  intended_leave_date: null,
  leave_request_reason: null,
  approved_at: null,
  approved_by_name: null,
};

/** A settled June rent charge for the tenancy above. */
export const paidPaymentRow = {
  application_id: 20,
  status: 'paid',
  amount: 4500,
  late_fee: 0,
  due_date: '2026-06-20',
  paid_date: '2026-06-19 08:00:00',
  grace_days: 3,
};
