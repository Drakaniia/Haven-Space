import { describe, expect, it } from 'vitest';

import app from '../src/index';
import {
  createSequenceEnv,
  landlordUser,
  boarderUser,
  updateRow,
  amenities,
  photos,
} from './landlord.fixtures';

describe('landlord property routes', () => {
  it('updates a landlord listing with address, amenities, and room expansion', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/listings/10',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          name: 'Updated Pine House',
          type: 'apartment',
          gender_preference: 'female',
          description: 'Updated description',
          status: 'inactive',
          address: '456 Rizal Ave',
          city: 'Quezon City',
          province: 'Metro Manila',
          latitude: '14.6',
          longitude: '121.0',
          rules: 'Quiet hours after 10 PM',
          amenities: ['WiFi', 'Kitchen'],
          monthlyPayment: '5200',
          monthlyDeposit: '1500',
          advancePayment: '2 months',
          min_stay: '3-months',
          total_rooms: 3,
          capacity: 2,
        }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: updateRow },
          {
            first: {
              address_line_1: '123 Mabini St',
              city: 'Manila',
              province: 'Metro Manila',
              latitude: 14.5995,
              longitude: 120.9842,
            },
          },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 2 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { first: { count: 1 } },
          { run: { success: true, meta: { last_row_id: 202, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 203, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 3 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      message: 'Listing updated successfully',
      data: { id: 10 },
    });
    expect(capturedBinds).toEqual([
      [3],
      [10, 3, 3],
      [100],
      ['456 Rizal Ave', 'Quezon City', 'Metro Manila', 14.6, 121, 100],
      [
        'Updated Pine House',
        'Updated description',
        5200,
        1500,
        '2 months',
        '3 months',
        'Quiet hours after 10 PM',
        'apartment',
        'female',
        'hidden',
        10,
        3,
        3,
      ],
      [10],
      [10, 'WiFi'],
      [10, 'Kitchen'],
      [10],
      [
        10,
        3,
        'Shared Room (2 persons) - Room 2',
        5200,
        '',
        1000,
        null,
        null,
        'available',
        'Room 2',
        'shared',
        2,
        0,
        0,
      ],
      [
        10,
        3,
        'Shared Room (2 persons) - Room 3',
        5200,
        '',
        1000,
        null,
        null,
        'available',
        'Room 3',
        'shared',
        2,
        0,
        0,
      ],
      [2, 'shared', 5200, 10],
    ]);
  });

  it('shrinks landlord listing rooms when the requested room count is lower', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/listings/10',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          id: 10,
          total_rooms: 1,
          capacity: 1,
        }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: { ...updateRow, address_id: null } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { first: { count: 3 } },
          { all: [{ id: 33 }, { id: 32 }] },
          { run: { success: true, meta: { last_row_id: 0, changes: 2 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      message: 'Listing updated successfully',
      data: { id: 10 },
    });
    expect(capturedBinds).toEqual([
      [3],
      [10, 3, 3],
      [
        'Pine House',
        'Near campus',
        4500,
        1000,
        '1 month',
        '6 months',
        'No smoking',
        'boarding-house',
        'any',
        'available',
        10,
        3,
        3,
      ],
      [10],
      [10, 2],
      [33, 32],
      [1, 'private', 4500, 10],
    ]);
  });

  it('updates listing photo order, inserts new photo URLs, and deletes removed photos', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/listings/10',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          photos: ['https://utfs.io/f/existing-cover-key', 'https://utfs.io/f/new-side-key'],
          photos_to_delete: ['https://utfs.io/f/removed-key'],
        }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: updateRow },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { all: [{ photo_url: 'https://utfs.io/f/existing-cover-key' }] },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      message: 'Listing updated successfully',
      data: { id: 10 },
    });
    expect(capturedBinds).toEqual([
      [3],
      [10, 3, 3],
      [
        'Pine House',
        'Near campus',
        4500,
        1000,
        '1 month',
        '6 months',
        'No smoking',
        'boarding-house',
        'any',
        'available',
        10,
        3,
        3,
      ],
      [10, 'https://utfs.io/f/removed-key'],
      [10],
      [0, 1, 10, 'https://utfs.io/f/existing-cover-key'],
      [10, 'https://utfs.io/f/new-side-key', 0, 1],
    ]);
  });

  it('returns PHP-compatible update errors for missing or inaccessible listings', async () => {
    const missingIdResponse = await app.request(
      'http://localhost/api/landlord/listings/not-a-number',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({}),
      },
      createSequenceEnv([{ first: landlordUser }])
    );

    expect(missingIdResponse.status).toBe(400);
    expect(await missingIdResponse.json()).toEqual({ error: 'Property ID is required' });

    const capturedBinds: unknown[][] = [];
    const inaccessibleResponse = await app.request(
      'http://localhost/api/landlord/listings/404',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({}),
      },
      createSequenceEnv([{ first: landlordUser }, { first: null }], capturedBinds)
    );

    expect(inaccessibleResponse.status).toBe(403);
    expect(await inaccessibleResponse.json()).toEqual({
      error: 'Property not found or access denied',
    });
    expect(capturedBinds).toEqual([[3], [404, 3, 3]]);
  });

  it('requires a landlord role for listing updates', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/listings/10',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({ id: 10 }),
      },
      createSequenceEnv([{ first: boarderUser }])
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Forbidden: You do not have permission to access this resource',
    });
  });
});
