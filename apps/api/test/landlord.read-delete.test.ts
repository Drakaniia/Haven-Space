import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import {
  createSequenceEnv,
  landlordUser,
  boarderUser,
  propertyRow,
  detailRow,
  amenities,
  photos,
} from './landlord.fixtures';

describe('landlord property routes', () => {
  it('returns landlord properties with the PHP response shape and  alias', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/properties',
      { headers: { 'X-User-ID': '3' } },
      createSequenceEnv(
        [{ first: landlordUser }, { all: [propertyRow] }, { all: amenities }, { all: photos }],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        properties: [
          {
            id: 10,
            name: 'Pine House',
            type: 'apartment',
            description: 'Near campus',
            address: '123 Mabini St',
            latitude: 14.5995,
            longitude: 120.9842,
            city: 'Manila',
            province: 'Metro Manila',
            price: 4500,
            // Raw stored status; the web owns the landlord wording
            // (`edit-listing-property-info` D15).
            status: 'available',
            listing_moderation_status: 'published',
            role: 'owner',
            total_rooms: 2,
            occupied_rooms: 1,
            monthly_revenue: 5000,
            created_at: '2026-05-01 10:00:00',
            amenities: ['WiFi', 'Laundry'],
            photos: ['/storage/properties/10/cover.jpg', '/uploads/side.jpg'],
            pending_applications: 3,
            shared_landlord_count: 0,
          },
        ],
        total_count: 1,
      },
    });
    expect(capturedBinds).toEqual([[3], [3, 3, 3], [10], [10]]);
  });

  it('returns an empty landlord property list from the non-php route', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/properties',
      { headers: { 'X-User-ID': '3' } },
      createSequenceEnv([{ first: landlordUser }, { all: [] }])
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        properties: [],
        total_count: 0,
      },
    });
  });

  it('returns single landlord property detail with amenities and photos', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/properties?id=10',
      { headers: { 'X-User-ID': '3' } },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: detailRow },
          { all: amenities },
          { all: photos },
          { all: [] },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        id: 10,
        name: 'Pine House',
        type: 'boarding-house',
        gender_preference: 'any',
        description: 'Near campus',
        address: '123 Mabini St',
        latitude: 14.5995,
        longitude: 120.9842,
        city: 'Manila',
        province: 'Metro Manila',
        price: 4500,
        deposit: 1000,
        capacity: '',
        min_stay: '6 months',
        availability: 'available-now',
        status: 'available',
        // Surfaced for the landlord detail page's publish pill
        // (`landlord-property-detail-page` D15/R16).
        listing_moderation_status: 'published',
        role: 'owner',
        total_rooms: 2,
        rooms: 2,
        occupied_rooms: 1,
        created_at: '2026-05-01 10:00:00',
        amenities: ['WiFi', 'Laundry'],
        photos: ['/storage/properties/10/cover.jpg', '/uploads/side.jpg'],
        rules: 'No smoking',
        monthlyPayment: 4500,
        monthlyDeposit: 1000,
        advancePayment: '1 month',
        authorized_landlords: [],
      },
    });
    expect(capturedBinds).toEqual([[3], [3, 10, 3, 3], [10], [10], [10]]);
  });

  it('returns PHP-compatible landlord property not found behavior', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/properties?id=404',
      { headers: { 'X-User-ID': '3' } },
      createSequenceEnv([{ first: landlordUser }, { first: null }])
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Property not found' });
  });

  it('soft deletes a landlord property and its rooms with the PHP response shape', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/properties?id=10',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '3' },
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: { id: 10, title: 'Pine House', role: 'owner' } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 2 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 0 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 0 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      message: 'Property deleted successfully',
      data: {
        property_id: 10,
        property_name: 'Pine House',
      },
    });
    expect(capturedBinds).toEqual([[3], [3, 10, 3, 3], [10, 3], [10], [3, 10], [3, 10]]);
  });

  it('requires a property ID for landlord property deletion', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/properties',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '3' },
      },
      createSequenceEnv([{ first: landlordUser }], capturedBinds)
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Property ID is required' });
    expect(capturedBinds).toEqual([[3]]);
  });

  it('returns PHP-compatible delete not found or access denied behavior', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/properties?id=404',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '3' },
      },
      createSequenceEnv([{ first: landlordUser }, { first: null }], capturedBinds)
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Property not found or access denied' });
    expect(capturedBinds).toEqual([[3], [3, 404, 3, 3]]);
  });

  it('requires a landlord role for landlord property deletion', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/properties?id=10',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '7' },
      },
      createSequenceEnv([{ first: boarderUser }])
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Forbidden: You do not have permission to access this resource',
    });
  });

  it('requires a landlord role for landlord properties', async () => {
    const response = await app.request(
      'http://localhost/api/landlord/properties',
      { headers: { 'X-User-ID': '7' } },
      createSequenceEnv([{ first: boarderUser }])
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'Forbidden: You do not have permission to access this resource',
    });
  });
});
