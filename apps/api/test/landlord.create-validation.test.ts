import { describe, expect, it } from 'vitest';

import app from '../src/index';
import {
  createSequenceEnv,
  landlordUser,
  boarderUser,
  updateRow,
  createListingPayload,
} from './landlord.fixtures';

describe('landlord property routes', () => {
  it('rejects invalid room payloads before writing anything', async () => {
    const tooManyRooms = Array.from({ length: 31 }, (_, index) => ({
      name: `Room ${index + 1}`,
      room_type: 'shared',
      capacity: 2,
      price: 3000,
    }));

    const tooManyResponse = await app.request(
      'http://localhost/api/landlord/listings',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
        body: JSON.stringify({ ...createListingPayload, rooms: tooManyRooms }),
      },
      // Only the auth lookup runs: validation happens before any insert.
      createSequenceEnv([{ first: landlordUser }])
    );

    expect(tooManyResponse.status).toBe(400);
    expect(await tooManyResponse.json()).toEqual({
      errors: ['A listing can have at most 30 rooms at a time.'],
    });

    const invalidResponse = await app.request(
      'http://localhost/api/landlord/listings',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
        body: JSON.stringify({
          ...createListingPayload,
          rooms: [
            { name: 'Room 1', room_type: 'penthouse', capacity: 2, price: 3000 },
            { name: 'Room 1', room_type: 'shared', capacity: 11, price: 3000 },
          ],
        }),
      },
      createSequenceEnv([{ first: landlordUser }])
    );

    expect(invalidResponse.status).toBe(400);
    expect(await invalidResponse.json()).toEqual({
      errors: [
        'Room 1: room type must be one of apartment_unit, bed_spacer, dormitory, double_room, quad_room, solo_room, triple_room.',
        'Room 1: capacity must be between 1 and 10.',
        'Room 1: room names must be unique within a listing.',
      ],
    });
  });

  it('returns PHP-compatible listing validation errors', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/listings',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ ...createListingPayload, propertyName: '' }),
      },
      createSequenceEnv([{ first: landlordUser }])
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      errors: {
        propertyName: 'Name is required',
      },
    });
  });

  it('returns PHP-compatible properties create validation errors', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/properties',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ propertyName: 'Missing address' }),
      },
      createSequenceEnv([{ first: landlordUser }])
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'Missing required fields: propertyName, propertyAddress, propertyPrice',
    });
  });

  it('publishing a rejected listing asks for another review (D11/R8)', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/listings/10',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ status: 'available' }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: { ...updateRow, listing_moderation_status: 'rejected' } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    // The property update, then the moderation reset: rejected is the one state a
    // Published choice moves back to pending review.
    expect(capturedBinds).toHaveLength(4);
    expect(capturedBinds[3]).toEqual([10, 3, 3]);
  });

  it('a save on an approved listing never touches moderation (D11)', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/listings/10',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ status: 'available' }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: updateRow },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    // Three queries: auth, the property lookup, the update. No moderation write.
    expect(capturedBinds).toHaveLength(3);
  });

  it('requires a landlord role for listing creation', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/listings',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify(createListingPayload),
      },
      createSequenceEnv([{ first: boarderUser }])
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Forbidden: You do not have permission to access this resource',
    });
  });
});
