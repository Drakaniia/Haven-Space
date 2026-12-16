import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createBoardersTestDb, seedAcceptedBoarder } from './landlord-boarders.fixtures';

describe('landlord boarder routes', () => {
  it('creates a manual boarder with the PHP response shape', async () => {
    const { pg, env, close } = await createBoardersTestDb();

    try {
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
        env
      );

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        success: boolean;
        data: { message: string; boarder_id: number };
      };
      expect(body.success).toBe(true);
      expect(body.data.message).toBe('Boarder added successfully');
      expect(body.data.boarder_id).toBeGreaterThan(0);

      const userRow = (
        await pg.query('SELECT first_name, last_name, email, role FROM users WHERE id = $1', [
          body.data.boarder_id,
        ])
      ).rows[0];
      expect(userRow).toEqual({
        first_name: 'Nia',
        last_name: 'Cruz',
        email: 'nia@example.com',
        role: 'boarder',
      });

      const appRow = (
        await pg.query(
          'SELECT boarder_id, landlord_id, room_id, status FROM applications WHERE boarder_id = $1',
          [body.data.boarder_id]
        )
      ).rows[0];
      expect(appRow).toEqual({
        boarder_id: body.data.boarder_id,
        landlord_id: 3,
        room_id: 11,
        status: 'accepted',
      });
    } finally {
      await close();
    }
  });

  it('creates a manual boarder application for an existing user', async () => {
    const { pg, env, close } = await createBoardersTestDb();

    try {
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
        env
      );

      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({
        success: true,
        data: {
          message: 'Boarder added successfully',
          boarder_id: 7,
        },
      });

      const appRows = (
        await pg.query('SELECT boarder_id, room_id, status FROM applications WHERE boarder_id = 7')
      ).rows;
      expect(appRows).toEqual([{ boarder_id: 7, room_id: 11, status: 'accepted' }]);
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible manual boarder create errors', async () => {
    const { env, close } = await createBoardersTestDb();

    try {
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
        env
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
        env
      );

      expect(missingField.status).toBe(400);
      expect(await missingField.json()).toEqual({ error: 'Missing required field: email' });
      expect(missingRoom.status).toBe(404);
      expect(await missingRoom.json()).toEqual({ error: 'Room not found or access denied' });
    } finally {
      await close();
    }
  });

  it('updates a manual boarder with the PHP response shape', async () => {
    const { pg, env, close } = await createBoardersTestDb();

    try {
      await seedAcceptedBoarder(pg);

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
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        data: {
          message: 'Boarder updated successfully',
          boarder_id: 7,
        },
      });

      expect(
        (await pg.query('SELECT first_name, last_name, email FROM users WHERE id = 7')).rows[0]
      ).toEqual({
        first_name: 'Bea',
        last_name: 'Reyes',
        email: 'bea.reyes@example.com',
      });
      expect((await pg.query('SELECT price, deposit FROM rooms WHERE id = 11')).rows[0]).toEqual({
        price: 5000,
        deposit: 1500,
      });
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible manual boarder update errors', async () => {
    const { env, close } = await createBoardersTestDb();

    try {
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
        env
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
        env
      );

      expect(missingField.status).toBe(400);
      expect(await missingField.json()).toEqual({ error: 'Missing required field: email' });
      expect(missingBoarder.status).toBe(404);
      expect(await missingBoarder.json()).toEqual({ error: 'Boarder not found' });
    } finally {
      await close();
    }
  });

  it('removes a manual boarder with the PHP response shape', async () => {
    const { pg, env, close } = await createBoardersTestDb();

    try {
      await seedAcceptedBoarder(pg);

      const response = await app.request(
        'http://localhost/api/landlord/boarders?id=7',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '3' },
        },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        data: {
          message: 'Boarder removed successfully',
        },
      });

      const appRow = (
        await pg.query<{ deleted_at: string | null }>(
          'SELECT deleted_at FROM applications WHERE id = 20'
        )
      ).rows[0];
      expect(appRow.deleted_at).not.toBeNull();
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible manual boarder delete errors', async () => {
    const { env, close } = await createBoardersTestDb();

    try {
      const missingId = await app.request(
        'http://localhost/api/landlord/boarders',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '3' },
        },
        env
      );
      const missingBoarder = await app.request(
        'http://localhost/api/landlord/boarders?id=404',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '3' },
        },
        env
      );

      expect(missingId.status).toBe(400);
      expect(await missingId.json()).toEqual({ error: 'Boarder id is required' });
      expect(missingBoarder.status).toBe(404);
      expect(await missingBoarder.json()).toEqual({ error: 'Boarder not found' });
    } finally {
      await close();
    }
  });
});
