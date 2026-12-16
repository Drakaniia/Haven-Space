import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { setupApplicationsFixture } from './applications.fixtures';

describe('application read routes', () => {
  it('returns boarder applications with the expected response shape', async () => {
    const { env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20 });

      const response = await app.request(
        'http://localhost/api/boarder/applications',
        { headers: { 'X-User-ID': '7' } },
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
        message: 'I am interested.',
        status: 'pending',
        room_title: 'Single Room',
        room_price: 5000,
        property_title: 'Pine House',
        property_address: '123 Mabini St, Manila, Metro Manila',
        property_id: 10,
        first_name: 'Ana',
        last_name: 'Reyes',
        landlord_email: 'ana@example.com',
      });
    } finally {
      await close();
    }
  });

  it('creates a boarder application with the expected response shape', async () => {
    const { env, close } = await setupApplicationsFixture();
    try {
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
        env
      );

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        data: Record<string, unknown>;
        message: string;
        success: boolean;
      };
      expect(body.success).toBe(true);
      expect(body.message).toBe('Application created successfully');
      expect(body.data).toMatchObject({
        boarder_id: 7,
        landlord_id: 3,
        room_id: 100,
        message: 'I am interested.',
        status: 'pending',
        property_title: 'Pine House',
        room_title: 'Single Room',
      });
    } finally {
      await close();
    }
  });

  it('returns create validation errors', async () => {
    const { env, close } = await setupApplicationsFixture();
    try {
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
        env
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
        env
      );

      expect(invalidJsonResponse.status).toBe(400);
      expect(await invalidJsonResponse.json()).toEqual({ error: 'Invalid JSON input' });

      expect(missingMessageResponse.status).toBe(400);
      expect(await missingMessageResponse.json()).toEqual({
        error: 'Missing required field: message',
      });
    } finally {
      await close();
    }
  });

  it('rejects application creation for a missing room', async () => {
    const { env, close } = await setupApplicationsFixture();
    try {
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
        env
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'Invalid room_id: Room does not exist' });
    } finally {
      await close();
    }
  });

  it('rejects duplicate active application creation', async () => {
    const { env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20, status: 'pending' });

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
        env
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: 'You have already applied to this room. Status: pending',
      });
    } finally {
      await close();
    }
  });

  it('hard deletes a soft-deleted duplicate before creating a new application', async () => {
    const { pg, env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({
        id: 55,
        status: 'cancelled',
        deletedAt: '2026-05-01T11:00:00Z',
      });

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
        env
      );

      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        data: Record<string, unknown>;
        message: string;
        success: boolean;
      };
      expect(body.success).toBe(true);
      expect(body.data.message).toBe('I am interested again.');

      const oldRow = await pg.query('SELECT id FROM applications WHERE id = 55');
      expect(oldRow.rows).toHaveLength(0);
    } finally {
      await close();
    }
  });

  it('returns application detail for the owning boarder or landlord', async () => {
    const { env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20 });

      const boarderResponse = await app.request(
        'http://localhost/api/boarder/applications/20',
        { headers: { 'X-User-ID': '7' } },
        env
      );
      const landlordResponse = await app.request(
        'http://localhost/api/landlord/applications/20',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(boarderResponse.status).toBe(200);
      expect(
        ((await boarderResponse.json()) as { data: Record<string, unknown> }).data
      ).toMatchObject({
        id: 20,
        boarder_first_name: 'Bo',
        landlord_first_name: 'Ana',
      });

      expect(landlordResponse.status).toBe(200);
      expect(
        ((await landlordResponse.json()) as { data: Record<string, unknown> }).data
      ).toMatchObject({
        id: 20,
        boarder_first_name: 'Bo',
        landlord_first_name: 'Ana',
      });
    } finally {
      await close();
    }
  });

  it('returns application not-found behavior for missing or unauthorized access', async () => {
    const { env, close, seedApplication } = await setupApplicationsFixture();
    try {
      await seedApplication({ id: 20, boarderId: 99 });

      const missingResponse = await app.request(
        'http://localhost/api/boarder/applications/404',
        { headers: { 'X-User-ID': '7' } },
        env
      );
      const unauthorizedOwnerResponse = await app.request(
        'http://localhost/api/boarder/applications/20',
        { headers: { 'X-User-ID': '7' } },
        env
      );

      expect(missingResponse.status).toBe(404);
      expect(await missingResponse.json()).toEqual({ error: 'Application not found' });

      expect(unauthorizedOwnerResponse.status).toBe(404);
      expect(await unauthorizedOwnerResponse.json()).toEqual({ error: 'Application not found' });
    } finally {
      await close();
    }
  });
});
