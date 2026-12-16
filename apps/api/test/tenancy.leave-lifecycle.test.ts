import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { setupTenancyFixture } from './tenancy.fixtures';

describe('tenancy and leave request routes', () => {
  it('rejects a second leave request while one is pending', async () => {
    const { pg, env, close } = await setupTenancyFixture();
    try {
      const first = await app.request(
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
      expect(first.status).toBe(200);

      const second = await app.request(
        'http://localhost/api/boarder/leave-request',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '2',
          },
          body: JSON.stringify({
            reason: 'Changed my mind',
            leave_date: '2026-08-01',
            message: 'Second attempt.',
          }),
        },
        env
      );

      expect(second.status).toBe(409);
      expect(await second.json()).toEqual({
        error:
          'You already have a pending leave request. Please wait for your landlord to review it before submitting another.',
      });
      // The original request is untouched.
      expect(
        (
          await pg.query(
            'SELECT leave_request_status, leave_request_reason FROM applications WHERE id = 200'
          )
        ).rows[0]
      ).toEqual({
        leave_request_status: 'pending',
        leave_request_reason: 'Moving closer to work',
      });
    } finally {
      await close();
    }
  });

  it('closes an approved leave on read once its date has passed', async () => {
    const { pg, env, close } = await setupTenancyFixture();
    try {
      await pg.exec(`
        UPDATE applications
        SET leave_request_status = 'approved',
            intended_leave_date = '2020-01-01'
        WHERE id = 200;
      `);

      const tenancy = await app.request(
        'http://localhost/api/boarder/tenancy',
        { headers: { 'X-User-ID': '2' } },
        env
      );
      expect(tenancy.status).toBe(200);
      expect(await tenancy.json()).toEqual({
        success: true,
        data: null,
        message: 'No active tenancy found',
      });
      expect(
        (
          await pg.query(
            `
              SELECT status, leave_request_status, deleted_at IS NOT NULL AS deleted
              FROM applications
              WHERE id = 200
            `
          )
        ).rows[0]
      ).toEqual({ status: 'ended', leave_request_status: 'approved', deleted: true });
      expect((await pg.query('SELECT boarder_status FROM users WHERE id = 2')).rows[0]).toEqual({
        boarder_status: 'new',
      });

      // The landlord's boarders list reconciles the same way.
      await pg.exec(`
        UPDATE applications
        SET status = 'confirmed', deleted_at = NULL, leave_request_status = 'approved',
            intended_leave_date = '2020-01-01'
        WHERE id = 200;
        UPDATE users SET boarder_status = 'accepted' WHERE id = 2;
      `);
      const list = await app.request(
        'http://localhost/api/landlord/boarders?propertyId=10',
        { headers: { 'X-User-ID': '3' } },
        env
      );
      expect(list.status).toBe(200);
      expect(await list.json()).toEqual({
        success: true,
        data: { boarders: [], total_count: 0 },
      });
      expect((await pg.query('SELECT status FROM applications WHERE id = 200')).rows[0]).toEqual({
        status: 'ended',
      });
    } finally {
      await close();
    }
  });

  it('rejects a second leave request while one is approved', async () => {
    const { pg, env, close } = await setupTenancyFixture();
    try {
      await pg.exec(`
        UPDATE applications
        SET leave_request_status = 'approved',
            intended_leave_date = '2999-07-15'
        WHERE id = 200;
      `);

      const response = await app.request(
        'http://localhost/api/boarder/leave-request',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '2',
          },
          body: JSON.stringify({
            reason: 'Changed my mind',
            leave_date: '2999-08-01',
            message: 'Second attempt.',
          }),
        },
        env
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: 'Your leave request has already been approved. Your tenancy ends on 2999-07-15.',
      });
    } finally {
      await close();
    }
  });

  it('no longer exposes the decline endpoint', async () => {
    const { env, close } = await setupTenancyFixture();
    try {
      const response = await app.request(
        'http://localhost/api/landlord/decline-leave-request',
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

      expect(response.status).toBe(404);
    } finally {
      await close();
    }
  });

  it('returns PHP-compatible tenancy and leave validation errors', async () => {
    const { pg, env, close } = await setupTenancyFixture();
    try {
      const missingBody = await app.request(
        'http://localhost/api/boarder/leave-request',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-ID': '2',
          },
          body: JSON.stringify({ reason: 'Other' }),
        },
        env
      );

      expect(missingBody.status).toBe(400);
      expect(await missingBody.json()).toEqual({
        error: 'Reason, leave date, and message are required',
      });

      await pg.exec('UPDATE applications SET deleted_at = CURRENT_TIMESTAMP WHERE id = 200');
      const noTenancy = await app.request(
        'http://localhost/api/boarder/tenancy',
        { headers: { 'X-User-ID': '2' } },
        env
      );

      expect(noTenancy.status).toBe(200);
      expect(await noTenancy.json()).toEqual({
        success: true,
        data: null,
        message: 'No active tenancy found',
      });
    } finally {
      await close();
    }
  });
});
