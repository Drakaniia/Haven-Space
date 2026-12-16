import type { Env } from '../src/env';
import type {
  LandlordAmenityRow,
  LandlordPhotoRow,
  LandlordPropertyDetailRow,
  LandlordPropertyListRow,
  LandlordPropertyUpdateRow,
} from '../src/features/landlord/repositories/landlord-properties';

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

export const propertyRow: LandlordPropertyListRow = {
  id: 10,
  title: 'Pine House',
  description: 'Near campus',
  address: '123 Mabini St',
  city: 'Manila',
  province: 'Metro Manila',
  latitude: 14.5995,
  longitude: 120.9842,
  price: 4500,
  status: 'available',
  listing_moderation_status: 'published',
  role: 'owner',
  created_at: '2026-05-01 10:00:00',
  rooms_count: 2,
  occupied_rooms: 1,
  monthly_revenue: 5000,
  property_type: 'Apartment',
  pending_applications: 3,
  shared_landlord_count: 0,
};

export const detailRow: LandlordPropertyDetailRow = {
  id: 10,
  title: 'Pine House',
  description: 'Near campus',
  property_type: 'boarding-house',
  gender_preference: 'any',
  address: '123 Mabini St',
  latitude: 14.5995,
  longitude: 120.9842,
  city: 'Manila',
  province: 'Metro Manila',
  price: 4500,
  deposit: 1000,
  advance: '1 month',
  min_stay: '6 months',
  property_rules: 'No smoking',
  status: 'available',
  listing_moderation_status: 'published',
  role: 'owner',
  landlord_id: 3,
  owner_first_name: 'Lara',
  owner_last_name: 'Landlord',
  owner_email: 'lara@example.com',
  created_at: '2026-05-01 10:00:00',
  rooms_count: 2,
  occupied_rooms: 1,
};

export const updateRow: LandlordPropertyUpdateRow = {
  id: 10,
  address_id: 100,
  title: 'Pine House',
  description: 'Near campus',
  price: 4500,
  deposit: 1000,
  advance: '1 month',
  min_stay: '6 months',
  property_rules: 'No smoking',
  property_type: 'boarding-house',
  gender_preference: 'any',
  listing_moderation_status: 'published',
};

export const amenities: LandlordAmenityRow[] = [
  { property_id: 10, amenity_name: 'WiFi' },
  { property_id: 10, amenity_name: 'Laundry' },
];

export const photos: LandlordPhotoRow[] = [
  { property_id: 10, photo_url: 'cover.jpg', is_cover: 1 },
  { property_id: 10, photo_url: '/uploads/side.jpg', is_cover: 0 },
];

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
