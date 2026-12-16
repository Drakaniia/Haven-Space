import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { setupApplicationsFixture } from './applications.fixtures';

describe('application status routes', () => {
  it('returns landlord applications with the expected response shape', async () => {
    const { env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20 });

      const response = await app.request(
        'http://localhost/api/landlord/applications',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as { data: Record<string, unknown>[] };
      expect(body.data).toHaveLength(1);
      expect(body.data[0]).toMatchObject({
        id: 20,
        boarder_id: 7,
        landlord_id: 3,
        room_id: 100,
        status: 'pending',
        first_name: 'Bo',
        last_name: 'Arce',
        email: 'bo@example.com',
        property_title: 'Pine House',
      });
    } finally {
      await close();
    }
  });

  it('updates application status for a verified landlord and verifies boarder email', async () => {
    const { pg, env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20, status: 'pending' });

      const response = await app.request(
        'http://localhost/api/landlord/applications/20/status',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ status: 'accepted' }),
        },
        env
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        data: Record<string, unknown>;
        message: string;
      };
      expect(body.message).toBe('Status updated successfully');
      expect(body.data).toMatchObject({ id: 20, status: 'accepted' });

      const boarder = await pg.query<{ email_verified: boolean }>(
        'SELECT email_verified FROM users WHERE id = 7'
      );
      expect(boarder.rows[0]?.email_verified).toBe(true);
    } finally {
      await close();
    }
  });

  it('returns status validation errors', async () => {
    const { env, close } = await setupApplicationsFixture();
    try {
      const missingStatusResponse = await app.request(
        'http://localhost/api/landlord/applications/20/status',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({}),
        },
        env
      );
      const invalidStatusResponse = await app.request(
        'http://localhost/api/landlord/applications/20/status',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ status: 'confirmed' }),
        },
        env
      );

      expect(missingStatusResponse.status).toBe(400);
      expect(await missingStatusResponse.json()).toEqual({ error: 'Status is required' });

      expect(invalidStatusResponse.status).toBe(400);
      expect(await invalidStatusResponse.json()).toEqual({ error: 'Invalid status: confirmed' });
    } finally {
      await close();
    }
  });

  it('returns status update authorization and state machine errors', async () => {
    const { env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20, status: 'pending' });
      await seedApplication({ id: 21, status: 'accepted' });
      await seedApplication({ id: 22, status: 'confirmed' });
      await seedApplication({ id: 23, status: 'ended' });

      const missingResponse = await app.request(
        'http://localhost/api/landlord/applications/404/status',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ status: 'accepted' }),
        },
        env
      );
      const unauthorizedResponse = await app.request(
        'http://localhost/api/landlord/applications/20/status',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '98',
          },
          body: JSON.stringify({ status: 'accepted' }),
        },
        env
      );
      const processedResponse = await app.request(
        'http://localhost/api/landlord/applications/21/status',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ status: 'rejected' }),
        },
        env
      );
      const confirmedResponse = await app.request(
        'http://localhost/api/landlord/applications/22/status',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ status: 'accepted' }),
        },
        env
      );
      const endedResponse = await app.request(
        'http://localhost/api/landlord/applications/23/status',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ status: 'rejected' }),
        },
        env
      );

      expect(missingResponse.status).toBe(403);
      expect(await missingResponse.json()).toEqual({ error: 'Application not found' });

      expect(unauthorizedResponse.status).toBe(403);
      expect(await unauthorizedResponse.json()).toEqual({ error: 'Unauthorized' });

      expect(processedResponse.status).toBe(403);
      expect(await processedResponse.json()).toEqual({
        error: 'Application has already been processed',
      });

      expect(confirmedResponse.status).toBe(403);
      expect(await confirmedResponse.json()).toEqual({
        error: 'Application has already been processed',
      });

      expect(endedResponse.status).toBe(403);
      expect(await endedResponse.json()).toEqual({
        error: 'Application has already been processed',
      });
    } finally {
      await close();
    }
  });

  it('requires a verified landlord for application status updates', async () => {
    const { env, close } = await setupApplicationsFixture();
    try {
      const response = await app.request(
        'http://localhost/api/landlord/applications/20/status',
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '97',
          },
          body: JSON.stringify({ status: 'accepted' }),
        },
        env
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: 'Account verification required',
        code: 'VERIFICATION_REQUIRED',
        message:
          'Your account is pending verification. Write operations are not allowed until an admin approves your account.',
      });
    } finally {
      await close();
    }
  });
});
