import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { setupApplicationsFixture } from './applications.fixtures';

describe('application delete routes', () => {
  it('deletes a boarder application with the expected response shape', async () => {
    const { pg, env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20, status: 'pending' });

      const response = await app.request(
        'http://localhost/api/boarder/applications/20',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '7' },
        },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ message: 'Application deleted successfully' });

      const row = await pg.query<{ status: string; deleted_at: string | null }>(
        'SELECT status, deleted_at FROM applications WHERE id = 20'
      );
      expect(row.rows[0]?.status).toBe('cancelled');
      expect(row.rows[0]?.deleted_at).not.toBeNull();
    } finally {
      await close();
    }
  });

  it('returns delete errors for missing and invalid applications', async () => {
    const { env, close } = await setupApplicationsFixture();
    try {
      const missingResponse = await app.request(
        'http://localhost/api/boarder/applications/404',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '7' },
        },
        env
      );
      const invalidIdResponse = await app.request(
        'http://localhost/api/boarder/applications/not-a-number',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '7' },
        },
        env
      );

      expect(missingResponse.status).toBe(403);
      expect(await missingResponse.json()).toEqual({ error: 'Application not found' });

      expect(invalidIdResponse.status).toBe(403);
      expect(await invalidIdResponse.json()).toEqual({ error: 'Application not found' });
    } finally {
      await close();
    }
  });

  it('blocks withdrawing a confirmed application (state machine)', async () => {
    const { env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20, status: 'confirmed' });

      const response = await app.request(
        'http://localhost/api/boarder/applications/20',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '7' },
        },
        env
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: 'This application can no longer be withdrawn. Contact your landlord for assistance.',
      });
    } finally {
      await close();
    }
  });

  it('blocks withdrawing an already-ended application (state machine)', async () => {
    const { env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20, status: 'rejected' });

      const response = await app.request(
        'http://localhost/api/boarder/applications/20',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '7' },
        },
        env
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: 'This application can no longer be withdrawn. Contact your landlord for assistance.',
      });
    } finally {
      await close();
    }
  });

  it('marks a withdrawn accepted application as cancelled before soft-deleting it', async () => {
    const { pg, env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20, status: 'accepted' });

      const response = await app.request(
        'http://localhost/api/boarder/applications/20',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '7' },
        },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ message: 'Application deleted successfully' });

      const row = await pg.query<{ status: string; deleted_at: string | null }>(
        'SELECT status, deleted_at FROM applications WHERE id = 20'
      );
      expect(row.rows[0]?.status).toBe('cancelled');
      expect(row.rows[0]?.deleted_at).not.toBeNull();
    } finally {
      await close();
    }
  });

  it('rejects delete when the boarder does not own the application', async () => {
    const { env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20, boarderId: 99, status: 'pending' });

      const response = await app.request(
        'http://localhost/api/boarder/applications/20',
        {
          method: 'DELETE',
          headers: { 'X-User-ID': '7' },
        },
        env
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'Unauthorized' });
    } finally {
      await close();
    }
  });
});
