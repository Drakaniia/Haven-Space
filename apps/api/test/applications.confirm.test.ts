import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { setupApplicationsFixture } from './applications.fixtures';

describe('application confirm routes', () => {
  it('confirms an accepted boarder application and updates room/boarder/other apps', async () => {
    const { pg, env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20, status: 'accepted' });
      await seedApplication({ id: 21, status: 'pending' });

      const response = await app.request(
        'http://localhost/api/boarder/applications/20/confirm',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ payment_method: 'cash' }),
        },
        env
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        data: Record<string, unknown>;
        message: string;
        success: boolean;
      };
      expect(body.success).toBe(true);
      expect(body.message).toBe('Booking confirmed successfully');
      expect(body.data).toMatchObject({
        id: 20,
        status: 'confirmed',
        payment_method: 'cash',
      });
      expect(body.data.confirmed_at).toBeTruthy();

      const room = await pg.query<{ occupied: number; status: string }>(
        'SELECT occupied, status FROM rooms WHERE id = 100'
      );
      expect(room.rows[0]).toEqual({ occupied: 1, status: 'occupied' });

      const user = await pg.query<{ boarder_status: string }>(
        'SELECT boarder_status FROM users WHERE id = 7'
      );
      expect(user.rows[0]?.boarder_status).toBe('accepted');

      const otherApp = await pg.query<{ status: string; deleted_at: string | null }>(
        'SELECT status, deleted_at FROM applications WHERE id = 21'
      );
      expect(otherApp.rows[0]?.status).toBe('cancelled');
      expect(otherApp.rows[0]?.deleted_at).not.toBeNull();
    } finally {
      await close();
    }
  });

  it('returns confirm validation errors', async () => {
    const { env, close } = await setupApplicationsFixture();
    try {
      const missingPaymentResponse = await app.request(
        'http://localhost/api/boarder/applications/20/confirm',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({}),
        },
        env
      );
      const invalidIdResponse = await app.request(
        'http://localhost/api/boarder/applications/not-a-number/confirm',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ payment_method: 'cash' }),
        },
        env
      );

      expect(missingPaymentResponse.status).toBe(400);
      expect(await missingPaymentResponse.json()).toEqual({ error: 'Payment method is required' });

      expect(invalidIdResponse.status).toBe(403);
      expect(await invalidIdResponse.json()).toEqual({ error: 'Application not found' });
    } finally {
      await close();
    }
  });

  it('rejects confirmation for missing, unauthorized, or non-accepted applications', async () => {
    const { env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20, boarderId: 99, status: 'accepted' });
      await seedApplication({ id: 21, boarderId: 7, status: 'pending' });

      const missingResponse = await app.request(
        'http://localhost/api/boarder/applications/404/confirm',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ payment_method: 'cash' }),
        },
        env
      );
      const unauthorizedResponse = await app.request(
        'http://localhost/api/boarder/applications/20/confirm',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ payment_method: 'cash' }),
        },
        env
      );
      const pendingResponse = await app.request(
        'http://localhost/api/boarder/applications/21/confirm',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '7',
          },
          body: JSON.stringify({ payment_method: 'cash' }),
        },
        env
      );

      expect(missingResponse.status).toBe(403);
      expect(await missingResponse.json()).toEqual({ error: 'Application not found' });

      expect(unauthorizedResponse.status).toBe(403);
      expect(await unauthorizedResponse.json()).toEqual({ error: 'Unauthorized' });

      expect(pendingResponse.status).toBe(403);
      expect(await pendingResponse.json()).toEqual({
        error: 'Only accepted applications can be confirmed',
      });
    } finally {
      await close();
    }
  });
});
