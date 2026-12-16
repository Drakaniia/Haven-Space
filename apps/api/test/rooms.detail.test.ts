import { describe, expect, it } from 'vitest';

import app from '../src/index';
import type {
  AmenityRow,
  DetailPropertyRow,
  PropertyPhotoRow,
  RoomPhotoRow,
  RoomRow,
} from '../src/features/listings/repositories/listings';
import { createSequenceEnv } from './rooms.fixtures';

describe('room routes', () => {
  it('returns room detail with the PHP response envelope', async () => {
    const property: DetailPropertyRow = {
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
      property_type: 'boarding-house',
      deposit: 2000,
      advance: '1 month',
      min_stay: '3 months',
      house_rules: '["No smoking","Quiet hours"]',
      gender_preference: 'female',
      property_rules: 'Keep shared areas clean.',
    };
    const amenities: AmenityRow[] = [{ property_id: 10, amenity_name: 'WiFi' }];
    const photos: PropertyPhotoRow[] = [
      { property_id: 10, photo_url: '/uploads/cover.jpg', is_cover: 1 },
    ];
    const rooms: RoomRow[] = [
      {
        property_id: 10,
        id: 100,
        room_number: 'A1',
        room_type: 'Single',
        capacity: 1,
        deposit: 1000,
        status: 'available',
        room_price: 5000,
        title: 'Window room',
        description: 'Bright private room',
        size: 12,
      },
    ];
    const roomPhotos: RoomPhotoRow[] = [{ room_id: 100, photo_url: '/uploads/room-a1.jpg' }];

    const response = await app.request(
      'http://localhost/api/rooms/detail?id=10',
      {},
      createSequenceEnv([
        { first: property },
        { all: amenities },
        { all: photos },
        { all: rooms },
        { first: { property_count: 2 } },
        { all: roomPhotos },
      ])
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      data: {
        id: 10,
        title: 'Pine House',
        description: 'Near campus',
        address: '123 Mabini St',
        city: 'Manila',
        province: 'Metro Manila',
        // Same headline rule as the browse list (spec D10).
        price: 5000,
        latitude: 14.5995,
        longitude: 120.9842,
        propertyType: 'boarding-house',
        deposit: '2000',
        advance: '1 month',
        minStay: '3 months',
        capacity: '',
        availabilityStatus: '',
        rating: 4.5,
        reviews: 0,
        roomTypes: 'Single',
        availability: 'Available Now',
        availableRooms: 1,
        totalRooms: 1,
        amenities: ['WiFi'],
        houseRules: ['No smoking', 'Quiet hours'],
        genderPreference: 'female',
        propertyRules: 'Keep shared areas clean.',
        images: ['/uploads/cover.jpg'],
        coverImage: '/uploads/cover.jpg',
        badges: ['verified'],
        rooms: [
          {
            id: 100,
            roomNumber: 'A1',
            roomType: 'Single',
            price: 5000,
            deposit: 1000,
            advancePayment: null,
            floorNumber: null,
            status: 'available',
            capacity: 1,
            occupied: 0,
            freeSlots: 1,
            description: 'Bright private room',
            size: 12,
            images: ['/uploads/room-a1.jpg'],
            furnishing: 'Not specified',
          },
        ],
        landlord: {
          id: 3,
          name: 'Ana Reyes',
          properties: 2,
          rating: 4.7,
        },
        createdAt: '2020-01-01T00:00:00.000Z',
      },
    });
  });

  it('returns PHP-compatible room detail errors', async () => {
    const missingIdResponse = await app.request(
      'http://localhost/api/rooms/detail',
      {},
      createSequenceEnv([])
    );
    const notFoundResponse = await app.request(
      'http://localhost/api/rooms/detail?id=404',
      {},
      createSequenceEnv([{ first: null }])
    );

    expect(missingIdResponse.status).toBe(400);
    expect(await missingIdResponse.json()).toEqual({ error: 'Property ID is required' });

    expect(notFoundResponse.status).toBe(404);
    expect(await notFoundResponse.json()).toEqual({ error: 'Property not found' });
  });

  it('returns similar rooms with the PHP response shape and capped limit', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/rooms/similar?id=10&limit=99',
      {},
      createSequenceEnv(
        [
          {
            first: {
              price: 5000,
              city: 'Manila',
              province: 'Metro Manila',
              landlord_id: 3,
            },
          },
          {
            all: [
              {
                id: 11,
                title: 'Oak Studio',
                description: 'Near train',
                price: 5200,
                address: '456 Rizal Ave',
                city: 'Manila',
                province: 'Metro Manila',
                rating: 0,
                review_count: 0,
                cover_image: '/uploads/oak.jpg',
              },
              {
                id: 12,
                title: 'Maple Room',
                description: null,
                price: 4800,
                address: null,
                city: 'Quezon City',
                province: 'Metro Manila',
                rating: 0,
                review_count: 0,
                cover_image: null,
              },
            ],
          },
        ],
        capturedBinds
      )
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      data: [
        {
          id: 11,
          title: 'Oak Studio',
          description: 'Near train',
          price: 5200,
          address: '456 Rizal Ave',
          city: 'Manila',
          province: 'Metro Manila',
          rating: 0,
          reviewCount: 0,
          coverImage: '/uploads/oak.jpg',
        },
        {
          id: 12,
          title: 'Maple Room',
          description: '',
          price: 4800,
          address: '',
          city: 'Quezon City',
          province: 'Metro Manila',
          rating: 0,
          reviewCount: 0,
          coverImage: '/assets/images/placeholder-room.svg',
        },
      ],
    });
    expect(capturedBinds[0]).toEqual([10]);
    expect(capturedBinds[1]).toEqual([
      10,
      2000,
      12500,
      'Manila',
      'Metro Manila',
      'Manila',
      5000,
      10,
    ]);
  });

  it('returns PHP-compatible similar room errors', async () => {
    const missingIdResponse = await app.request(
      'http://localhost/api/rooms/similar',
      {},
      createSequenceEnv([])
    );
    const notFoundResponse = await app.request(
      'http://localhost/api/rooms/similar?id=404',
      {},
      createSequenceEnv([{ first: null }])
    );

    expect(missingIdResponse.status).toBe(400);
    expect(await missingIdResponse.json()).toEqual({ error: 'Property ID is required' });

    expect(notFoundResponse.status).toBe(404);
    expect(await notFoundResponse.json()).toEqual({ error: 'Property not found' });
  });
});
