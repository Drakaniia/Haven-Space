import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import type { Env } from '../src/env';
import type {
  AmenityRow,
  PropertyPhotoRow,
  RoomPhotoRow,
  RoomRow,
} from '../src/features/listings/repositories/listing-relations';
import type {
  DetailPropertyRow,
  PublicPropertyRow,
} from '../src/features/listings/repositories/listings';
import type { PopularLocationRow } from '../src/features/listings/repositories/locations';
import { createSequenceEnv } from './rooms.fixtures';

function createDb(rows: PopularLocationRow[]): D1Database {
  return {
    prepare: () =>
      ({
        bind: () => ({
          all: async () => ({ results: rows }),
        }),
      } as unknown as D1PreparedStatement),
  } as unknown as D1Database;
}

function createEnv(rows: PopularLocationRow[]): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    DB: createDb(rows),
  };
}

describe('room routes', () => {
  it('returns the fixed Bukidnon popular locations with the PHP response shape', async () => {
    // The chips are a curated list now (d30281a), not a query, so DB rows are ignored.
    const response = await app.request(
      'http://localhost/api/rooms/popular-locations?limit=2',
      {},
      createEnv([{ city: 'City of Manila', province: 'Metro Manila', property_count: 8 }])
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        locations: [
          {
            name: 'Malaybalay City, Bukidnon',
            search_value: 'Malaybalay City, Bukidnon',
            property_count: 0,
            avg_price: 0,
            min_price: 0,
            max_price: 0,
            price_range: 'Various prices',
          },
          {
            name: 'Valencia City, Bukidnon',
            search_value: 'Valencia City, Bukidnon',
            property_count: 0,
            avg_price: 0,
            min_price: 0,
            max_price: 0,
            price_range: 'Various prices',
          },
        ],
      },
    });
  });

  it('returns every popular location when the limit exceeds the list', async () => {
    const response = await app.request(
      'http://localhost/api/rooms/popular-locations?limit=99',
      {},
      createEnv([])
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.locations).toHaveLength(5);
  });

  it('returns public room listings with the PHP response shape', async () => {
    const property: PublicPropertyRow = {
      id: 10,
      title: 'Pine House',
      description: 'Near campus',
      address: '123 Mabini St',
      city: 'Manila',
      province: 'Metro Manila',
      price: 4500,
      latitude: 14.5995,
      longitude: 120.9842,
      listing_moderation_status: 'published',
      created_at: '2020-01-01T00:00:00.000Z',
      landlord_id: 3,
      landlord_first_name: 'Ana',
      landlord_last_name: 'Reyes',
    };
    const amenities: AmenityRow[] = [
      { property_id: 10, amenity_name: 'WiFi' },
      { property_id: 10, amenity_name: 'Laundry' },
    ];
    const photos: PropertyPhotoRow[] = [
      { property_id: 10, photo_url: '/uploads/cover.jpg', is_cover: 1 },
      { property_id: 10, photo_url: '/uploads/side.jpg', is_cover: 0 },
    ];
    const rooms: RoomRow[] = [
      {
        property_id: 10,
        id: 100,
        room_number: 'A1',
        room_type: 'Single',
        capacity: 1,
        status: 'available',
        room_price: 5000,
        title: 'Window room',
      },
      {
        property_id: 10,
        id: 101,
        room_number: 'A2',
        room_type: 'Shared',
        capacity: 2,
        occupied: 2,
        status: 'occupied',
        room_price: 4200,
        title: 'Shared room',
      },
    ];
    const roomPhotos: RoomPhotoRow[] = [{ room_id: 100, photo_url: '/uploads/room-a1.jpg' }];

    const response = await app.request(
      'http://localhost/api/rooms/public?limit=20&offset=0',
      {},
      createSequenceEnv([
        { first: { total_count: 1 } },
        { all: [property] },
        { all: amenities },
        { all: photos },
        { all: rooms },
        { all: roomPhotos },
      ])
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      data: {
        properties: [
          {
            id: 10,
            title: 'Pine House',
            description: 'Near campus',
            address: '123 Mabini St',
            city: 'Manila',
            province: 'Metro Manila',
            // Spec D10: the headline price is the cheapest room (4200), not the
            // property's own price field (4500).
            price: 4200,
            latitude: 14.5995,
            longitude: 120.9842,
            rating: 4.5,
            reviews: 0,
            roomTypes: 'Available',
            availableRooms: 1,
            totalRooms: 2,
            capacity: '',
            minStay: '',
            availability: '',
            amenities: ['WiFi', 'Laundry'],
            image: '/uploads/cover.jpg',
            images: ['/uploads/cover.jpg', '/uploads/side.jpg'],
            badges: ['verified'],
            rooms: [
              {
                id: 100,
                room_number: 'A1',
                room_name: 'Single',
                type: 'Single',
                capacity: 1,
                occupied: 0,
                free_slots: 1,
                status: 'available',
                availability: 'Available',
                description: 'Window room',
                price: 5000,
                photos: ['/uploads/room-a1.jpg'],
                image: '/uploads/room-a1.jpg',
              },
              {
                id: 101,
                room_number: 'A2',
                room_name: 'Shared',
                type: 'Shared',
                capacity: 2,
                occupied: 2,
                free_slots: 0,
                status: 'occupied',
                availability: 'Occupied',
                description: 'Shared room',
                price: 4200,
                photos: [],
                image: '/assets/images/placeholder-room.svg',
              },
            ],
            landlord: {
              id: 3,
              name: 'Ana Reyes',
            },
            createdAt: '2020-01-01T00:00:00.000Z',
          },
        ],
        total_count: 1,
        limit: 20,
        offset: 0,
      },
    });
  });

  it('applies public listing filters and caps limit at 50', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/rooms/public?search=cebu&price_min=1000&price_max=5000&sort_by=price-low&limit=99&offset=3',
      {},
      createSequenceEnv(
        [{ first: { total_count: 0 } }, { all: [] }, { all: [] }, { all: [] }, { all: [] }],
        capturedBinds
      )
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.limit).toBe(50);
    expect(body.data.offset).toBe(3);
    expect(capturedBinds[0]).toEqual([
      '%cebu%',
      '%cebu%',
      '%cebu%',
      '%cebu%',
      '%cebu%',
      1000,
      5000,
    ]);
    expect(capturedBinds[1]).toEqual([
      '%cebu%',
      '%cebu%',
      '%cebu%',
      '%cebu%',
      '%cebu%',
      1000,
      5000,
      50,
      3,
    ]);
  });

  it('matches popular-location search values against city and province', async () => {
    // Regression: the popular-location chips send "City, Province" (e.g. "Sampaloc, Manila"),
    // which previously matched no row because the search only looked at title/address/description.
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/rooms/public?search=Sampaloc%2C%20Manila',
      {},
      createSequenceEnv(
        [{ first: { total_count: 0 } }, { all: [] }, { all: [] }, { all: [] }, { all: [] }],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(capturedBinds[0]).toEqual([
      '%Sampaloc%',
      '%Sampaloc%',
      '%Sampaloc%',
      '%Sampaloc%',
      '%Sampaloc%',
      '%Manila%',
      '%Manila%',
      '%Manila%',
      '%Manila%',
      '%Manila%',
    ]);
  });

  it('ignores comma-only search values', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/rooms/public?search=,,',
      {},
      createSequenceEnv(
        [{ first: { total_count: 0 } }, { all: [] }, { all: [] }, { all: [] }, { all: [] }],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    // No terms → no search clause, so nothing is bound for the where clause.
    expect(capturedBinds[0]).toEqual([]);
  });
});
