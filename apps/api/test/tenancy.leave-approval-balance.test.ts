import { describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';

import app from '../src/index';
import { addDays, manilaToday } from '../src/features/payments/repositories/helpers';
import { runMigrations, createEnv, seedTenancyData } from './tenancy.fixtures';

describe('tenancy and leave request routes', () => {
  it('refuses to approve a leave request while the tenant still owes money', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedTenancyData(sqlite);
    sqlite.exec(`
      UPDATE applications
      SET leave_request_status = 'pending',
          leave_request_date = '2026-10-01 08:00:00',
          leave_request_reason = 'Moving closer to work',
          intended_leave_date = '2999-07-15',
          deleted_at = NULL
      WHERE id = 200;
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
      createEnv(sqlite)
    );

    // Payment 300 (June rent) is still pending, so approval is a hard stop.
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: 'This tenant still owes ₱6,500. Settle or verify payments before approving.',
      code: 'unsettled_balance',
      details: { outstanding_amount: 6500 },
    });
    expect(
      sqlite
        .prepare(
          'SELECT leave_request_status, approved_at, approved_by FROM applications WHERE id = 200'
        )
        .get()
    ).toEqual({ leave_request_status: 'pending', approved_at: null, approved_by: null });
    expect(sqlite.prepare('SELECT status FROM rooms WHERE id = 100').get()).toEqual({
      status: 'occupied',
    });
    expect(sqlite.prepare('SELECT COUNT(*) as count FROM notifications').get()).toEqual({
      count: 0,
    });
    expect(sqlite.prepare('SELECT COUNT(*) as count FROM messages').get()).toEqual({ count: 0 });
  });

  it('treats a submitted-but-unverified payment as unsettled', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedTenancyData(sqlite);
    sqlite.exec(`
      UPDATE applications
      SET leave_request_status = 'pending',
          intended_leave_date = '2999-07-15',
          deleted_at = NULL
      WHERE id = 200;

      UPDATE payments SET status = 'awaiting_verification' WHERE id = 300;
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
      createEnv(sqlite)
    );

    expect(response.status).toBe(409);
    expect((await response.json()) as { error: string; code: string }).toMatchObject({
      code: 'unsettled_balance',
    });
  });

  it('ignores rent billed past the leave date, and approves with an acknowledged balance', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedTenancyData(sqlite);
    const leaveDate = addDays(manilaToday(), 40);
    sqlite
      .prepare(
        `UPDATE applications
            SET leave_request_status = 'pending', intended_leave_date = ?, deleted_at = NULL
          WHERE id = 200`
      )
      .run(leaveDate);
    // Pre-generated rent: one cycle inside the stay, one after the move-out.
    sqlite
      .prepare(
        `INSERT INTO payments (id, boarder_id, landlord_id, room_id, property_id, application_id, charge_type, amount, due_date, status)
         VALUES (302, 2, 3, 100, 10, 200, 'rent', 6500, ?, 'pending'),
                (303, 2, 3, 100, 10, 200, 'rent', 6500, ?, 'pending')`
      )
      .run(addDays(manilaToday(), 10), addDays(leaveDate, 5));

    const approve = (body: object) =>
      app.request(
        'http://localhost/api/landlord/approve-leave-request',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify(body),
        },
        createEnv(sqlite)
      );

    // June rent (300) + the in-stay cycle (302); the post-leave cycle (303) is not owed.
    const refused = await approve({ application_id: 200 });

    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { details: unknown }).details).toEqual({
      outstanding_amount: 13000,
    });

    const approved = await approve({ application_id: 200, acknowledge_balance: true });

    expect(approved.status).toBe(200);
    expect(
      sqlite
        .prepare('SELECT id, status FROM payments WHERE id IN (300, 302, 303) ORDER BY id')
        .all()
    ).toEqual([
      { id: 300, status: 'pending' },
      { id: 302, status: 'pending' },
      { id: 303, status: 'cancelled' },
    ]);
  });

  it('reports the tenant balance and the approver on the boarders list', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedTenancyData(sqlite);

    const listBoarders = async () => {
      const response = await app.request(
        'http://localhost/api/landlord/boarders?propertyId=10',
        { headers: { 'X-User-ID': '3' } },
        createEnv(sqlite)
      );

      return (await response.json()) as {
        data: {
          boarders: Array<{
            outstanding_amount: number;
            approved_at: string | null;
            approved_by_name: string | null;
          }>;
        };
      };
    };

    const before = await listBoarders();
    expect(before.data.boarders[0].outstanding_amount).toBe(6500);
    expect(before.data.boarders[0].approved_by_name).toBeNull();

    sqlite.exec(`
      UPDATE payments SET status = 'paid' WHERE id = 300;
      UPDATE applications
      SET leave_request_status = 'pending',
          intended_leave_date = '2999-07-15',
          deleted_at = NULL
      WHERE id = 200;
    `);

    const approved = await app.request(
      'http://localhost/api/landlord/approve-leave-request',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({ application_id: 200 }),
      },
      createEnv(sqlite)
    );
    expect(approved.status).toBe(200);

    const after = await listBoarders();
    expect(after.data.boarders[0].outstanding_amount).toBe(0);
    expect(after.data.boarders[0].approved_by_name).toBe('Lara Landlord');
    expect(typeof after.data.boarders[0].approved_at).toBe('string');
  });

  it('finalizes an approval immediately when the leave date has passed', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedTenancyData(sqlite);
    sqlite.exec(`
      UPDATE applications
      SET leave_request_status = 'pending',
          intended_leave_date = '2020-01-01',
          deleted_at = NULL
      WHERE id = 200;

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
      createEnv(sqlite)
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { finalized: boolean } };
    expect(body.data.finalized).toBe(true);
    expect(
      sqlite
        .prepare(
          `
            SELECT status, leave_request_status, deleted_at IS NOT NULL AS deleted
            FROM applications
            WHERE id = 200
          `
        )
        .get()
    ).toEqual({ status: 'ended', leave_request_status: 'approved', deleted: 1 });
    expect(sqlite.prepare('SELECT boarder_status FROM users WHERE id = 2').get()).toEqual({
      boarder_status: 'new',
    });
  });

  it('reports the outstanding balance on the tenancy payload', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    seedTenancyData(sqlite);

    const response = await app.request(
      'http://localhost/api/boarder/tenancy',
      { headers: { 'X-User-ID': '2' } },
      createEnv(sqlite)
    );
    const body = (await response.json()) as {
      data: { outstanding_balance: number; open_charge_count: number };
    };

    expect(response.status).toBe(200);
    expect(body.data.outstanding_balance).toBe(6500);
    expect(body.data.open_charge_count).toBe(1);
  });
});
