import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import {
  createSequenceEnv,
  landlordUser,
  propertyRow,
  roomRow,
} from './landlord-boarders.fixtures';

describe('landlord boarder routes', () => {
  it('creates a manual boarder with the PHP response shape', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/boarders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          property_id: 10,
          first_name: 'Nia',
          last_name: 'Cruz',
          email: 'nia@example.com',
          room_id: 11,
          move_in_date: '2026-05-29',
        }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: propertyRow },
          { first: roomRow },
          { first: null },
          { run: { success: true, meta: { last_row_id: 8, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 30, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      success: true,
      data: {
        message: 'Boarder added successfully',
        boarder_id: 8,
      },
    });
    expect(capturedBinds).toEqual([
      [3],
      [10, 3, 3],
      [11, 10],
      ['nia@example.com'],
      ['Nia', 'Cruz', 'nia@example.com'],
      [8, 3, 11, '2026-05-29'],
    ]);
  });

  it('creates a manual boarder application for an existing user', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/boarders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          property_id: 10,
          first_name: 'Bea',
          last_name: 'Santos',
          email: 'bea@example.com',
          room_id: 11,
          move_in_date: '2026-05-29',
        }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: propertyRow },
          { first: roomRow },
          { first: { id: 7 } },
          { run: { success: true, meta: { last_row_id: 31, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      success: true,
      data: {
        message: 'Boarder added successfully',
        boarder_id: 7,
      },
    });
    expect(capturedBinds).toEqual([
      [3],
      [10, 3, 3],
      [11, 10],
      ['bea@example.com'],
      [7, 3, 11, '2026-05-29'],
    ]);
  });

  it('returns PHP-compatible manual boarder create errors', async () => {
    const missingField = await app.request(
      'http://localhost/api/landlord/boarders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          property_id: 10,
          first_name: 'Nia',
          last_name: 'Cruz',
          room_id: 11,
        }),
      },
      createSequenceEnv([{ first: landlordUser }])
    );
    const missingRoom = await app.request(
      'http://localhost/api/landlord/boarders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          property_id: 10,
          first_name: 'Nia',
          last_name: 'Cruz',
          email: 'nia@example.com',
          room_id: 404,
        }),
      },
      createSequenceEnv([{ first: landlordUser }, { first: propertyRow }, { first: null }])
    );

    expect(missingField.status).toBe(400);
    expect(await missingField.json()).toEqual({ error: 'Missing required field: email' });
    expect(missingRoom.status).toBe(404);
    expect(await missingRoom.json()).toEqual({ error: 'Room not found or access denied' });
  });

  it('updates a manual boarder with the PHP response shape', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/boarders',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          id: 7,
          property_id: 10,
          first_name: 'Bea',
          last_name: 'Reyes',
          email: 'bea.reyes@example.com',
          room_id: 11,
          move_in_date: '2026-06-01',
          rent: 5000,
          deposit: 1500,
        }),
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { first: propertyRow },
          { first: { id: 20, room_id: 11 } },
          { first: roomRow },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      data: {
        message: 'Boarder updated successfully',
        boarder_id: 7,
      },
    });
    expect(capturedBinds).toEqual([
      [3],
      [10, 3, 3],
      [7, 10],
      [11, 10],
      ['Bea', 'Reyes', 'bea.reyes@example.com', 7],
      [11, '2026-06-01', 20],
      [5000, 1500, 11, 10],
    ]);
  });

  it('returns PHP-compatible manual boarder update errors', async () => {
    const missingField = await app.request(
      'http://localhost/api/landlord/boarders',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          id: 7,
          property_id: 10,
          first_name: 'Bea',
          last_name: 'Reyes',
          room_id: 11,
        }),
      },
      createSequenceEnv([{ first: landlordUser }])
    );
    const missingBoarder = await app.request(
      'http://localhost/api/landlord/boarders',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          id: 404,
          property_id: 10,
          first_name: 'Bea',
          last_name: 'Reyes',
          email: 'bea.reyes@example.com',
          room_id: 11,
        }),
      },
      createSequenceEnv([{ first: landlordUser }, { first: propertyRow }, { first: null }])
    );

    expect(missingField.status).toBe(400);
    expect(await missingField.json()).toEqual({ error: 'Missing required field: email' });
    expect(missingBoarder.status).toBe(404);
    expect(await missingBoarder.json()).toEqual({ error: 'Boarder not found' });
  });

  it('removes a manual boarder with the PHP response shape', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/landlord/boarders?id=7',
      {
        method: 'DELETE',
        headers: {
          'X-User-ID': '3',
        },
      },
      createSequenceEnv(
        [
          { first: landlordUser },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      data: {
        message: 'Boarder removed successfully',
      },
    });
    expect(capturedBinds).toEqual([[3], [7, 3, 3]]);
  });

  it('returns PHP-compatible manual boarder delete errors', async () => {
    const missingId = await app.request(
      'http://localhost/api/landlord/boarders',
      {
        method: 'DELETE',
        headers: {
          'X-User-ID': '3',
        },
      },
      createSequenceEnv([{ first: landlordUser }])
    );
    const missingBoarder = await app.request(
      'http://localhost/api/landlord/boarders?id=404',
      {
        method: 'DELETE',
        headers: {
          'X-User-ID': '3',
        },
      },
      createSequenceEnv([
        { first: landlordUser },
        { run: { success: true, meta: { last_row_id: 0, changes: 0 }, results: [] } },
      ])
    );

    expect(missingId.status).toBe(400);
    expect(await missingId.json()).toEqual({ error: 'Boarder id is required' });
    expect(missingBoarder.status).toBe(404);
    expect(await missingBoarder.json()).toEqual({ error: 'Boarder not found' });
  });
});
