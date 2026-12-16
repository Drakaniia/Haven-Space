import type { Database } from '../src/db';
import type { Env } from '../src/env';

export { createTestDb } from './pg';

export function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };
}

export function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export const listingPayload = {
  propertyName: 'Flow House',
  propertyType: 'apartment',
  genderPreference: 'any',
  propertyDescription: 'End-to-end flow listing',
  propertyPrice: 5500,
  propertyDeposit: 1500,
  propertyRooms: 1,
  propertyCapacity: 1,
  propertyAddress: '100 Flow Street',
  propertyCity: 'Manila',
  propertyProvince: 'Metro Manila',
  propertyLatitude: 14.5995,
  propertyLongitude: 120.9842,
  propertyAdvance: '1 month',
  propertyMinStay: '1-month',
  propertyRules: 'No smoking',
  amenities: ['WiFi'],
  rooms: [{ name: 'Flow Room 1', capacity: 1, roomType: 'single' }],
};
