import type { PGlite } from '@electric-sql/pglite';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import { createTestDb, type TestDbContext } from './pg';

export function createLandlordEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    JWT_SECRET: 'test-secret',
    TEST_DB: db,
  };
}

export async function seedLandlordUsers(pg: PGlite): Promise<void> {
  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status)
    VALUES
      (3, 'Lara', 'Landlord', 'lara@example.com', 'landlord', true, true, 'active'),
      (7, 'Bea', 'Boarder', 'boarder@example.com', 'boarder', true, true, 'active');
  `);
}

export async function createLandlordTestDb(): Promise<TestDbContext & { env: Env }> {
  const ctx = await createTestDb();
  await seedLandlordUsers(ctx.pg);
  return { ...ctx, env: createLandlordEnv(ctx.db) };
}

export async function seedPineHouse(
  pg: PGlite,
  options: {
    moderationStatus?: string;
    withAddress?: boolean;
    withLandlordProfile?: boolean;
    roomsCount?: number;
    withOccupiedRoom?: boolean;
    withPendingApplications?: number;
    withAmenities?: boolean;
    withPhotos?: boolean;
  } = {}
): Promise<void> {
  const {
    moderationStatus = 'published',
    withAddress = true,
    withLandlordProfile = false,
    roomsCount = 2,
    withOccupiedRoom = false,
    withPendingApplications = 0,
    withAmenities = true,
    withPhotos = true,
  } = options;

  if (withLandlordProfile) {
    await pg.exec(`
      INSERT INTO landlord_profiles (user_id, property_type)
      VALUES (3, 'Apartment');
    `);
  }

  if (withAddress) {
    await pg.exec(`
      INSERT INTO addresses (id, address_line_1, city, province, latitude, longitude)
      VALUES (100, '123 Mabini St', 'Manila', 'Metro Manila', 14.5995, 120.9842);
    `);
  }

  await pg.query(
    `
      INSERT INTO properties (
        id, landlord_id, address_id, title, description, property_type,
        gender_preference, price, deposit, advance, min_stay, property_rules,
        status, listing_moderation_status, created_at
      )
      VALUES (
        10, 3, $1, 'Pine House', 'Near campus', 'boarding-house',
        'any', 4500, 1000, '1 month', '6 months', 'No smoking',
        'available', $2, '2026-05-01 10:00:00+00'
      )
    `,
    [withAddress ? 100 : null, moderationStatus]
  );

  for (let i = 1; i <= roomsCount; i += 1) {
    const isOccupied = withOccupiedRoom && i === 1;
    await pg.query(
      `
        INSERT INTO rooms (id, property_id, landlord_id, room_number, title, room_type, price, deposit, capacity, status)
        VALUES ($1, 10, 3, $2, $3, 'private', $4, 1000, 1, $5)
      `,
      [
        30 + i,
        `Room ${i}`,
        `Room ${i}`,
        isOccupied ? 5000 : 4500,
        isOccupied ? 'occupied' : 'available',
      ]
    );
  }

  for (let i = 0; i < withPendingApplications; i += 1) {
    await pg.query(
      `
        INSERT INTO applications (boarder_id, landlord_id, room_id, message, status)
        VALUES (7, 3, 31, $1, 'pending')
      `,
      [`App ${i + 1}`]
    );
  }

  if (withAmenities) {
    await pg.exec(`
      INSERT INTO amenities (property_id, amenity_name)
      VALUES (10, 'Laundry'), (10, 'WiFi');
    `);
  }

  if (withPhotos) {
    await pg.exec(`
      INSERT INTO property_photos (property_id, photo_url, is_cover, display_order)
      VALUES
        (10, 'cover.jpg', true, 0),
        (10, '/uploads/side.jpg', false, 1);
    `);
  }
}

export const createListingPayload = {
  propertyName: 'Pine House',
  propertyType: 'apartment',
  genderPreference: 'any',
  propertyDescription: 'Near campus',
  propertyPrice: 4500,
  propertyDeposit: 1000,
  propertyAdvance: '1 month',
  propertyRooms: 2,
  propertyCapacity: 2,
  propertyAddress: '123 Mabini St',
  propertyCity: 'Manila',
  propertyProvince: 'Metro Manila',
  propertyLatitude: '14.5995',
  propertyLongitude: '120.9842',
  propertyRules: 'No smoking',
  amenities: ['WiFi', 'Laundry'],
  rooms: [
    { name: 'Room A', capacity: 1, roomType: 'single' },
    { name: 'Room B', capacity: 2, roomType: '' },
  ],
};
