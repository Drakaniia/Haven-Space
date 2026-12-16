import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createBoardersTestDb, seedAcceptedBoarder } from './landlord-boarders.fixtures';

describe('landlord boarder routes', () => {
  it('returns landlord boarders with the PHP response shape and alias', async () => {
    const { pg, env, close } = await createBoardersTestDb();

    try {
      await seedAcceptedBoarder(pg);
      await pg.exec(`
        INSERT INTO payments (
          application_id, boarder_id, landlord_id, room_id, property_id,
          amount, late_fee, due_date, paid_date, status, charge_type
        )
        VALUES (20, 7, 3, 11, 10, 4500, 0, '2026-06-20', '2026-06-19 08:00:00+00', 'paid', 'rent');
      `);

      const response = await app.request(
        'http://localhost/api/landlord/boarders?propertyId=10',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        success: boolean;
        data: { boarders: Array<Record<string, unknown>>; total_count: number };
      };
      expect(body.success).toBe(true);
      expect(body.data.total_count).toBe(1);
      expect(body.data.boarders[0]).toMatchObject({
        id: 7,
        application_id: 20,
        first_name: 'Bea',
        last_name: 'Santos',
        email: 'bea@example.com',
        phone: null,
        avatar_url: null,
        room_id: 11,
        room_title: 'Room 1',
        rent: 4500,
        deposit: 1000,
        application_message: 'I am interested.',
        status: 'active',
        leave_request_status: 'none',
        leave_request_date: null,
        intended_leave_date: null,
        leave_request_reason: null,
        payment_status: 'paid',
        payment_due_day: 20,
        last_payment_date: '2026-06-19',
        outstanding_amount: 0,
        approved_at: null,
        approved_by_name: null,
      });
    } finally {
      await close();
    }
  });

  it('maps pending and approved leave requests to leaving statuses', async () => {
    const { pg, env, close } = await createBoardersTestDb();

    try {
      await seedAcceptedBoarder(pg, {
        applicationId: 20,
        leaveRequestStatus: 'pending',
        createdAt: '2026-05-02 09:00:00+00',
      });
      await seedAcceptedBoarder(pg, {
        applicationId: 21,
        leaveRequestStatus: 'approved',
        intendedLeaveDate: '2099-12-31',
        createdAt: '2026-05-01 09:00:00+00',
      });

      const response = await app.request(
        'http://localhost/api/landlord/boarders?propertyId=10',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        data: { boarders: Array<{ application_id: number; status: string }> };
      };
      expect(body.data.boarders.map(b => b.status)).toEqual(['leaving', 'leaving_approved']);
    } finally {
      await close();
    }
  });

  it('returns an empty boarder list from the clean route alias', async () => {
    const { env, close } = await createBoardersTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/boarders?propertyId=10',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        data: {
          boarders: [],
          total_count: 0,
        },
      });
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible validation and property errors', async () => {
    const { env, close } = await createBoardersTestDb();

    try {
      const missingPropertyId = await app.request(
        'http://localhost/api/landlord/boarders',
        { headers: { 'X-User-ID': '3' } },
        env
      );
      const missingProperty = await app.request(
        'http://localhost/api/landlord/boarders?propertyId=404',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(missingPropertyId.status).toBe(400);
      expect(await missingPropertyId.json()).toEqual({ error: 'propertyId is required' });
      expect(missingProperty.status).toBe(404);
      expect(await missingProperty.json()).toEqual({ error: 'Property not found' });
    } finally {
      await close();
    }
  });

  it('requires a landlord role for landlord boarders', async () => {
    const { env, close } = await createBoardersTestDb();

    try {
      const response = await app.request(
        'http://localhost/api/landlord/boarders?propertyId=10',
        { headers: { 'X-User-ID': '7' } },
        env
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: 'Forbidden: You do not have permission to access this resource',
      });
    } finally {
      await close();
    }
  });
});
