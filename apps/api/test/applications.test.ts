import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import {
  applicationDetail,
  boarderApplication,
  boarderUser,
  createSequenceEnv,
  landlordUser,
} from './applications.fixtures';

describe('application read routes', () => {
  it('returns boarder applications with the PHP response shape', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/boarder/applications',
      { headers: { 'X-User-ID': '7' } },
      createSequenceEnv([{ first: boarderUser }, { all: [boarderApplication] }], capturedBinds)
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [boarderApplication] });
    expect(capturedBinds).toEqual([[7], [7]]);
  });

  it('creates a boarder application with the PHP response shape', async () => {
    const capturedBinds: unknown[][] = [];
    const createdApplication = { ...applicationDetail, id: 21 };
    const response = await app.request(
      'http://localhost/api/boarder/applications',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({
          room_id: 100,
          landlord_id: 3,
          message: 'I am interested.',
        }),
      },
      createSequenceEnv(
        [
          { first: boarderUser },
          { first: { id: 100, property_id: 10, landlord_id: 3, is_public: 1 } },
          { first: null },
          { run: { success: true, meta: { last_row_id: 21, changes: 1 }, results: [] } },
          { first: createdApplication },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      data: createdApplication,
      message: 'Application created successfully',
      success: true,
    });
    expect(capturedBinds).toEqual([
      [7],
      [100],
      [7, 100],
      [7, 3, 100, 'I am interested.', 'pending'],
      [21],
    ]);
  });

  it('returns PHP-compatible create validation errors', async () => {
    const invalidJsonResponse = await app.request(
      'http://localhost/api/boarder/applications',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({}),
      },
      createSequenceEnv([{ first: boarderUser }])
    );
    const missingMessageResponse = await app.request(
      'http://localhost/api/boarder/applications',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({ room_id: 100, landlord_id: 3 }),
      },
      createSequenceEnv([{ first: boarderUser }])
    );

    expect(invalidJsonResponse.status).toBe(400);
    expect(await invalidJsonResponse.json()).toEqual({ error: 'Invalid JSON input' });

    expect(missingMessageResponse.status).toBe(400);
    expect(await missingMessageResponse.json()).toEqual({
      error: 'Missing required field: message',
    });
  });

  it('rejects application creation for a missing room', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/boarder/applications',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({
          room_id: 404,
          landlord_id: 3,
          message: 'I am interested.',
        }),
      },
      createSequenceEnv([{ first: boarderUser }, { first: null }], capturedBinds)
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Invalid room_id: Room does not exist' });
    expect(capturedBinds).toEqual([[7], [404]]);
  });

  it('rejects duplicate active application creation', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/boarder/applications',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({
          room_id: 100,
          landlord_id: 3,
          message: 'I am interested.',
        }),
      },
      createSequenceEnv(
        [
          { first: boarderUser },
          { first: { id: 100, property_id: 10, landlord_id: 3, is_public: 1 } },
          { first: { id: 20, status: 'pending', deleted_at: null } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'You have already applied to this room. Status: pending',
    });
    expect(capturedBinds).toEqual([[7], [100], [7, 100]]);
  });

  it('hard deletes a soft-deleted duplicate before creating a new application', async () => {
    const capturedBinds: unknown[][] = [];
    const createdApplication = { ...applicationDetail, id: 22, message: 'I am interested again.' };
    const response = await app.request(
      'http://localhost/api/boarder/applications',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '7',
        },
        body: JSON.stringify({
          room_id: 100,
          landlord_id: 3,
          message: 'I am interested again.',
        }),
      },
      createSequenceEnv(
        [
          { first: boarderUser },
          { first: { id: 100, property_id: 10, landlord_id: 3, is_public: 1 } },
          { first: { id: 55, status: 'cancelled', deleted_at: '2026-05-01 11:00:00' } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 22, changes: 1 }, results: [] } },
          { first: createdApplication },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      data: createdApplication,
      message: 'Application created successfully',
      success: true,
    });
    expect(capturedBinds).toEqual([
      [7],
      [100],
      [7, 100],
      [55],
      [7, 3, 100, 'I am interested again.', 'pending'],
      [22],
    ]);
  });

  it('returns application detail for the owning boarder or landlord', async () => {
    const boarderResponse = await app.request(
      'http://localhost/api/boarder/applications/20',
      { headers: { 'X-User-ID': '7' } },
      createSequenceEnv([{ first: boarderUser }, { first: applicationDetail }])
    );
    const landlordResponse = await app.request(
      'http://localhost/api/landlord/applications/20',
      { headers: { 'X-User-ID': '3' } },
      createSequenceEnv([{ first: landlordUser }, { first: applicationDetail }])
    );

    expect(boarderResponse.status).toBe(200);
    expect(await boarderResponse.json()).toEqual({ data: applicationDetail });

    expect(landlordResponse.status).toBe(200);
    expect(await landlordResponse.json()).toEqual({ data: applicationDetail });
  });

  it('returns PHP-compatible application not-found behavior', async () => {
    const missingResponse = await app.request(
      'http://localhost/api/boarder/applications/404',
      { headers: { 'X-User-ID': '7' } },
      createSequenceEnv([{ first: boarderUser }, { first: null }])
    );
    const unauthorizedOwnerResponse = await app.request(
      'http://localhost/api/boarder/applications/20',
      { headers: { 'X-User-ID': '7' } },
      createSequenceEnv([
        { first: boarderUser },
        { first: { ...applicationDetail, boarder_id: 99 } },
      ])
    );

    expect(missingResponse.status).toBe(404);
    expect(await missingResponse.json()).toEqual({ error: 'Application not found' });

    expect(unauthorizedOwnerResponse.status).toBe(404);
    expect(await unauthorizedOwnerResponse.json()).toEqual({ error: 'Application not found' });
  });
});
