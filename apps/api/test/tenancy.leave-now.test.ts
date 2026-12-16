import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { addDays, manilaToday } from '../src/features/payments/repositories/helpers';
import { setupTenancyFixture } from './tenancy.fixtures';

describe('tenancy and leave request routes', () => {
  it('blocks leave now until the balance is settled, then records the early departure', async () => {
    const { pg, env, close } = await setupTenancyFixture();
    try {
      await pg.exec(`
        UPDATE applications
        SET leave_request_status = 'approved',
            leave_request_date = '2026-10-01 08:00:00',
            leave_request_reason = 'Moving closer to work',
            intended_leave_date = '2999-07-15',
            deleted_at = NULL
        WHERE id = 200;
      `);

      const request = () =>
        app.request(
          'http://localhost/api/boarder/leave-now',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-User-ID': '2',
            },
            body: JSON.stringify({ application_id: 200 }),
          },
          env
        );

      const blocked = await request();
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toEqual({
        error:
          'You have an outstanding balance of ₱6,500. Settle your fees before you can leave now.',
      });
      expect((await pg.query('SELECT status FROM applications WHERE id = 200')).rows[0]).toEqual({
        status: 'confirmed',
      });

      await pg.exec("UPDATE payments SET status = 'paid' WHERE id = 300");

      const allowed = await request();
      expect(allowed.status).toBe(200);
      expect(await allowed.json()).toEqual({
        success: true,
        message: "You've moved out. Your tenancy has ended.",
        data: {
          application_id: 200,
          property_name: 'Accepted House',
          room_number: 'A1',
          move_out_date: manilaToday(),
        },
      });

      expect(
        (
          await pg.query(
            `
              SELECT status, leave_request_status, intended_leave_date, deleted_at IS NOT NULL AS deleted
              FROM applications
              WHERE id = 200
            `
          )
        ).rows[0]
      ).toEqual({
        status: 'ended',
        leave_request_status: 'approved',
        intended_leave_date: '2999-07-15',
        deleted: true,
      });
      expect((await pg.query('SELECT boarder_status FROM users WHERE id = 2')).rows[0]).toEqual({
        boarder_status: 'new',
      });
      // The room was not decremented a second time.
      expect((await pg.query('SELECT status FROM rooms WHERE id = 100')).rows[0]).toEqual({
        status: 'occupied',
      });

      const notification = (
        await pg.query<{
          type: string;
          title: string;
          message: string;
          metadata: Record<string, unknown>;
        }>('SELECT type, title, message, metadata FROM notifications WHERE user_id = 3')
      ).rows[0];
      expect(notification.type).toBe('boarder_left_early');
      expect(notification.title).toBe('Boarder moved out early');
      expect(notification.message).toBe(
        'Benny Boarder moved out of A1 at Accepted House today, earlier than the approved July 15, 2999.'
      );
      expect(notification.metadata).toEqual({
        application_id: 200,
        property_id: 10,
        room_id: 100,
        room_number: 'A1',
        approved_leave_date: '2999-07-15',
        actual_move_out_date: manilaToday(),
      });

      const activityResponse = await app.request(
        `http://localhost/api/landlord/activity?from=${addDays(manilaToday(), -30)}&to=${addDays(
          manilaToday(),
          1
        )}`,
        { headers: { 'X-User-ID': '3' } },
        env
      );
      expect(activityResponse.status).toBe(200);
      const activity = (await activityResponse.json()) as {
        data: { events: Array<{ type: string; status: string; date: string; subject: string }> };
      };
      expect(
        activity.data.events.find(
          item => item.type === 'tenancy_move_out' && item.status === 'left_early'
        )
      ).toMatchObject({ date: manilaToday(), subject: 'Benny Boarder' });

      const again = await request();
      expect(again.status).toBe(404);
    } finally {
      await close();
    }
  });

  it('blocks leave now while a payment awaits verification', async () => {
    const { pg, env, close } = await setupTenancyFixture();
    try {
      await pg.exec(`
        UPDATE applications
        SET leave_request_status = 'approved',
            intended_leave_date = '2999-07-15',
            deleted_at = NULL
        WHERE id = 200;
        UPDATE payments SET status = 'awaiting_verification' WHERE id = 300;
      `);

      const response = await app.request(
        'http://localhost/api/boarder/leave-now',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '2',
          },
          body: JSON.stringify({ application_id: 200 }),
        },
        env
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error:
          'You have an outstanding balance of ₱6,500. Settle your fees before you can leave now.',
      });
    } finally {
      await close();
    }
  });

  it('refuses leave now before the landlord approves the leave', async () => {
    const { pg, env, close } = await setupTenancyFixture();
    try {
      await pg.exec(`
        UPDATE applications
        SET leave_request_status = 'pending',
            intended_leave_date = '2999-07-15',
            deleted_at = NULL
        WHERE id = 200;
        UPDATE payments SET status = 'paid' WHERE id = 300;
      `);

      const response = await app.request(
        'http://localhost/api/boarder/leave-now',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '2',
          },
          body: JSON.stringify({ application_id: 200 }),
        },
        env
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: 'You can only leave now after your landlord approves your leave request.',
      });
    } finally {
      await close();
    }
  });

  it('requires an application id for leave now', async () => {
    const { env, close } = await setupTenancyFixture();
    try {
      const response = await app.request(
        'http://localhost/api/boarder/leave-now',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '2',
          },
          body: JSON.stringify({}),
        },
        env
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'Application ID is required' });
    } finally {
      await close();
    }
  });
});
