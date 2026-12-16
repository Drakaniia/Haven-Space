import { describe, expect, it } from 'vitest';

import app from '../src/index';
import {
  createSequenceEnv,
  landlordUser,
  amenities,
  photos,
  createListingPayload,
} from './landlord.fixtures';

describe('landlord property routes', () => {
  it('creates a landlord listing with rooms and amenities', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/listings',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify(createListingPayload),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { run: { success: true, meta: { last_row_id: 100, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 10, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 201, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 202, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      message: 'Listing created successfully',
      data: {
        id: 10,
        title: 'Pine House',
        // A new listing is a draft (`edit-listing-property-info` D4/R14).
        status: 'draft',
        room_ids: [201, 202],
      },
    });
    expect(capturedBinds).toEqual([
      [3],
      ['123 Mabini St', 'Manila', 'Metro Manila', 14.5995, 120.9842],
      [
        3,
        'Pine House',
        'apartment',
        'Near campus',
        100,
        4500,
        1000,
        '1 month',
        // No min_stay in the body: create writes the default (d30281a).
        '1 month or longer',
        '[]',
        'any',
        'No smoking',
      ],
      // Legacy 'single' is normalized on write; every room also carries size and
      // the new occupied count now.
      [10, 3, 'Room A', 4500, '', 1000, null, null, 'available', 'Room A', 'private', 1, 0, 0],
      [10, 3, 'Room B', 4500, '', 1000, null, null, 'available', 'Room B', 'double_room', 2, 0, 0],
      [10, 'WiFi'],
      [10, 'Laundry'],
    ]);
  });

  it('creates a property through the PHP properties alias', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/properties',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          propertyName: 'Draft Pine House',
          propertyDescription: 'Published from draft',
          propertyAddress: '789 Luna St',
          propertyCity: 'Cebu City',
          propertyProvince: 'Cebu',
          propertyLatitude: '10.3157',
          propertyLongitude: '123.8854',
          propertyPrice: '6200',
          propertyStatus: 'available',
          amenities: ['WiFi', 'Study Area'],
        }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { run: { success: true, meta: { last_row_id: 120, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 20, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      success: true,
      data: {
        property_id: 20,
        message: 'Property created successfully',
      },
    });
    expect(capturedBinds).toEqual([
      [3],
      ['789 Luna St', 'Cebu City', 'Cebu', 10.3157, 123.8854],
      [3, 'Draft Pine House', 'Published from draft', 120, 6200, 'available'],
      [20, 'WiFi'],
      [20, 'Study Area'],
    ]);
  });

  it('creates fallback rooms when custom room data is absent', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/listings',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ ...createListingPayload, rooms: [] }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { run: { success: true, meta: { last_row_id: 100, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 10, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 201, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 202, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      message: 'Listing created successfully',
      data: {
        id: 10,
        title: 'Pine House',
        // A new listing is a draft (`edit-listing-property-info` D4/R14).
        status: 'draft',
        room_ids: [201, 202],
      },
    });
    expect(capturedBinds[3]).toEqual([
      10,
      3,
      'Shared Room (2 persons) - Room 1',
      4500,
      '',
      1000,
      null,
      null,
      'available',
      'Room 1',
      'double_room',
      2,
      0,
      0,
    ]);
    expect(capturedBinds[4]).toEqual([
      10,
      3,
      'Shared Room (2 persons) - Room 2',
      4500,
      '',
      1000,
      null,
      null,
      'available',
      'Room 2',
      'double_room',
      2,
      0,
      0,
    ]);
  });

  it('creates a listing with full per-room details and no minimum stay', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/listings',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          ...createListingPayload,
          amenities: [],
          rooms: [
            {
              name: 'Private A',
              room_type: 'private',
              capacity: 1,
              price: 3200,
              deposit: 1200,
              size: 12,
              description: 'Sunny corner room',
              status: 'available',
            },
            {
              name: 'Dorm B',
              room_type: 'dorm',
              capacity: 6,
              price: 1500,
              deposit: 500,
            },
          ],
        }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { run: { success: true, meta: { last_row_id: 100, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 10, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 201, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 202, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      message: 'Listing created successfully',
      data: {
        id: 10,
        title: 'Pine House',
        status: 'draft',
        // Creation order is the contract the create page maps photos with.
        room_ids: [201, 202],
      },
    });

    // Property insert binds end with houseRules/genderPreference/propertyRules;
    // index 8 is min_stay, which falls back to the default (d30281a).
    expect(capturedBinds[2][8]).toBe('1 month or longer');
    expect(capturedBinds[3]).toEqual([
      10,
      3,
      'Private A',
      3200,
      'Sunny corner room',
      1200,
      null,
      null,
      'available',
      'Private A',
      'private',
      1,
      12,
      0,
    ]);
    expect(capturedBinds[4]).toEqual([
      10,
      3,
      'Dorm B',
      1500,
      '',
      500,
      null,
      null,
      'available',
      'Dorm B',
      'dorm',
      6,
      0,
      0,
    ]);
  });
});
