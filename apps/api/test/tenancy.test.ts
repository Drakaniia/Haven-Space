import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { setupTenancyFixture } from './tenancy.fixtures';

describe('tenancy and leave request routes', () => {
  it('returns current boarder tenancy with the PHP response shape', async () => {
    const { env, close } = await setupTenancyFixture();
    try {
      const response = await app.request(
        'http://localhost/api/boarder/tenancy',
        { headers: { 'X-User-ID': '2' } },
        env
      );
      const body = (await response.json()) as {
        success: boolean;
        data: {
          application_id: number;
          property_name: string;
          room_number: string;
          monthly_rent: number;
          house_rules: string[];
          landlord: { name: string; phone: string; is_verified: boolean };
        };
      };

      expect(response.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.data.application_id).toBe(200);
      expect(body.data.property_name).toBe('Accepted House');
      expect(body.data.room_number).toBe('A1');
      expect(body.data.monthly_rent).toBe(6500);
      expect(body.data.house_rules).toEqual(['No loud music']);
      expect(body.data.landlord).toEqual({
        id: 3,
        name: 'Lara Landlord',
        email: 'landlord@example.com',
        phone: '09170000000',
        is_verified: true,
      });
    } finally {
      await close();
    }
  });

  it('sends a leave request message and keeps the tenancy active with a pending leave request', async () => {
    const { pg, env, close } = await setupTenancyFixture();
    try {
      const response = await app.request(
        'http://localhost/api/boarder/leave-request',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '2',
          },
          body: JSON.stringify({
            reason: 'Moving closer to work',
            leave_date: '2026-07-01',
            message: 'Thank you for hosting me.',
          }),
        },
        env
      );
      const body = (await response.json()) as {
        success: boolean;
        data: {
          conversation_id: number;
          message_id: number;
          leave_date: string;
          outstanding_amount: number;
        };
      };

      expect(response.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.data.conversation_id).toBeGreaterThan(0);
      expect(body.data.message_id).toBeGreaterThan(0);
      expect(body.data.leave_date).toBe('July 1, 2026');
      // The tenant learns about the debt that would block approval now, not when
      // the landlord refuses (spec §4.7).
      expect(body.data.outstanding_amount).toBe(6500);

      expect(
        (
          await pg.query(
            `
              SELECT status, leave_request_status, leave_request_reason, intended_leave_date, deleted_at IS NOT NULL AS deleted
              FROM applications
              WHERE id = 200
            `
          )
        ).rows[0]
      ).toEqual({
        status: 'confirmed',
        leave_request_status: 'pending',
        leave_request_reason: 'Moving closer to work',
        intended_leave_date: '2026-07-01',
        deleted: false,
      });
      // The tenancy stays visible and the room stays occupied while pending.
      expect((await pg.query('SELECT boarder_status FROM users WHERE id = 2')).rows[0]).toEqual({
        boarder_status: 'accepted',
      });
      expect((await pg.query('SELECT status FROM payments WHERE id = 300')).rows[0]).toEqual({
        status: 'pending',
      });
      expect((await pg.query('SELECT status FROM rooms WHERE id = 100')).rows[0]).toEqual({
        status: 'occupied',
      });
      expect((await pg.query('SELECT COUNT(*)::int as count FROM messages')).rows[0]).toEqual({
        count: 1,
      });

      const tenancyResponse = await app.request(
        'http://localhost/api/boarder/tenancy',
        { headers: { 'X-User-ID': '2' } },
        env
      );
      const tenancyBody = (await tenancyResponse.json()) as {
        data: { application_id: number; leave_request_status: string; intended_leave_date: string };
      };
      expect(tenancyBody.data.application_id).toBe(200);
      expect(tenancyBody.data.leave_request_status).toBe('pending');
      expect(tenancyBody.data.intended_leave_date).toBe('2026-07-01');
    } finally {
      await close();
    }
  });

  it('approves a pending leave request without ending the tenancy and notifies the boarder', async () => {
    const { pg, env, close } = await setupTenancyFixture();
    try {
      await pg.exec(`
        UPDATE applications
        SET leave_request_status = 'pending',
            leave_request_date = '2026-10-01 08:00:00',
            leave_request_reason = 'Moving closer to work',
            intended_leave_date = '2999-07-15',
            deleted_at = NULL
        WHERE id = 200;

        -- Approval is gated on a settled balance (spec §3.5), so clear the June rent.
        UPDATE payments SET status = 'paid' WHERE id = 300;
      `);

      const response = await app.request(
        'http://localhost/api/landlord/approve-leave-request',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '3',
          },
          body: JSON.stringify({ application_id: 200 }),
        },
        env
      );

      expect(response.status).toBe(200);
      const approvedBody = (await response.json()) as {
        success: boolean;
        message: string;
        data: { approved_at: string; approved_by_name: string };
      };
      expect(approvedBody).toMatchObject({
        success: true,
        message: 'Leave request approved successfully',
        data: {
          application_id: 200,
          boarder_name: 'Benny Boarder',
          intended_leave_date: '2999-07-15',
          finalized: false,
          approved_by_name: 'Lara Landlord',
        },
      });
      expect(typeof approvedBody.data.approved_at).toBe('string');
      // The tenancy stays active until the leave date and the room is released now.
      // Open charges deliberately stay owed so Leave now can require settlement.
      expect(
        (
          await pg.query(
            `
              SELECT status, leave_request_status, approved_by, approved_by_name,
                     approved_at IS NOT NULL AS approved, deleted_at IS NOT NULL AS deleted
              FROM applications
              WHERE id = 200
            `
          )
        ).rows[0]
      ).toEqual({
        status: 'confirmed',
        leave_request_status: 'approved',
        approved_by: 3,
        approved_by_name: 'Lara Landlord',
        approved: true,
        deleted: false,
      });
      expect((await pg.query('SELECT status FROM rooms WHERE id = 100')).rows[0]).toEqual({
        status: 'available',
      });
      expect((await pg.query('SELECT boarder_status FROM users WHERE id = 2')).rows[0]).toEqual({
        boarder_status: 'accepted',
      });
      // Approval leaves the ledger alone; the balance gate above is what keeps a
      // debt from being stranded behind a released room.
      expect((await pg.query('SELECT id, status FROM payments ORDER BY id')).rows).toEqual([
        { id: 300, status: 'paid' },
        { id: 301, status: 'paid' },
      ]);

      // The boarder is told in the bell and in the leave conversation, as the landlord.
      const notification = (
        await pg.query<{
          type: string;
          title: string;
          message: string;
          metadata: Record<string, unknown>;
        }>('SELECT type, title, message, metadata FROM notifications WHERE user_id = 2')
      ).rows[0];
      expect(notification.type).toBe('leave_request_approved');
      expect(notification.title).toBe('Leave approved by Lara Landlord');
      expect(notification.message).toBe(
        'Your leave request has been approved. Your tenancy at Accepted House ends on July 15, 2999.'
      );
      expect(notification.metadata).toEqual({
        application_id: 200,
        intended_leave_date: '2999-07-15',
        route: '/boarder/tenancy',
      });
      expect((await pg.query('SELECT sender_id, message_text FROM messages')).rows).toEqual([
        {
          sender_id: 3,
          message_text:
            'Your leave request has been approved. Your tenancy at Accepted House ends on July 15, 2999.',
        },
      ]);
    } finally {
      await close();
    }
  });
});
