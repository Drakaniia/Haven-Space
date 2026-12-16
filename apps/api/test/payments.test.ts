import { describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';

import app from '../src/index';
import {
  addMonthsClamped,
  effectiveStatus,
  manilaToday,
  nextDueAfter,
  roundMoney,
} from '../src/features/payments/repositories/helpers';
import { runBillingJob } from '../src/features/payments/repositories/billing-run';
import { generateScheduleForApplication } from '../src/features/payments/repositories/schedule';
import { createEnv, runMigrationsUpTo, setup, chargeRow } from './payments.fixtures';

describe('payments against a database that predates the migrations', () => {
  /*
    The screenshot that opened spec `payments-shell-reverification` showed the
    ledger rendering "Internal server error": the dev database was at 0020 while
    the code selected `0021`'s columns. The API now names that situation.
  */
  it('reports a stale schema as 503 database_schema_stale, not a bare 500', async () => {
    const db = new Database(':memory:');
    runMigrationsUpTo(db, '0020_messages.sql');
    db.exec(`
      INSERT INTO users (
        id, first_name, last_name, email, password_hash, role,
        is_verified, email_verified, account_status, boarder_status, created_at
      )
      VALUES (3, 'Lara', 'Landlord', 'landlord@example.com', 'hash', 'landlord', 1, 1, 'active', NULL, '2026-01-02 08:00:00');
    `);

    // Landlord 3 owns nothing yet — the query still fails at prepare time on the
    // missing `properties.late_fee_grace_days` / `payments.charge_type` columns.
    const response = await app.request(
      'http://localhost/api/landlord/payments',
      { headers: { 'X-User-ID': '3' } },
      createEnv(db)
    );

    expect(response.status).toBe(503);

    const body = (await response.json()) as { error: string; code?: string };

    expect(body.code).toBe('database_schema_stale');
    expect(body.error).toContain('migrate:local');
  });
});

describe('payment helpers', () => {
  it('bills the first full charge on the next due date, never pro-rated', () => {
    expect(nextDueAfter('2026-01-15', 15)).toBe('2026-02-15');
    expect(nextDueAfter('2026-01-20', 20)).toBe('2026-02-20');
  });

  it('clamps a month-end due day to the shorter month', () => {
    expect(nextDueAfter('2026-01-31', 31)).toBe('2026-02-28');
    expect(addMonthsClamped('2026-02-28', 1, 31)).toBe('2026-03-31');
    expect(addMonthsClamped('2026-01-31', 1, 31)).toBe('2026-02-28');
  });

  it('derives overdue from the due date plus the grace period', () => {
    expect(effectiveStatus('pending', '2026-02-15', 3, '2026-02-18')).toBe('pending');
    expect(effectiveStatus('pending', '2026-02-15', 3, '2026-02-19')).toBe('overdue');
    expect(effectiveStatus('pending', '2026-02-15', 0, '2026-02-16')).toBe('overdue');
    expect(effectiveStatus('paid', '2026-02-15', 3, '2026-06-01')).toBe('paid');
  });

  it('resolves today in Asia/Manila, not UTC', () => {
    expect(manilaToday(new Date('2026-02-15T17:30:00Z'))).toBe('2026-02-16');
    expect(roundMoney(4500.005)).toBe(4500.01);
  });
});

describe('billing schedule generation', () => {
  it('creates move-in deposit, advance and only the first month of rent, idempotently', async () => {
    const { sqlite, env } = setup();
    const db = env.DB!;

    const first = await generateScheduleForApplication(db, 200);

    expect(first.first_due_date).toBe('2026-02-15');
    expect(first.created).toBe(3);

    const rentRows = sqlite
      .prepare(
        `SELECT due_date, amount, generation_key FROM payments WHERE charge_type = 'rent' ORDER BY due_date`
      )
      .all() as Array<{ due_date: string; amount: number; generation_key: string }>;

    expect(rentRows.map(row => row.due_date)).toEqual(['2026-02-15']);
    expect(rentRows[0].amount).toBe(6500);
    expect(rentRows[0].generation_key).toBe('rent:200:2026-02-15');
    expect(chargeRow(sqlite, 'deposit')?.generation_key).toBe('deposit:200');
    expect(chargeRow(sqlite, 'deposit')?.due_date).toBe('2026-01-15');
    expect(chargeRow(sqlite, 'advance')?.generation_key).toBe('advance:200');
    expect(chargeRow(sqlite, 'advance')?.due_date).toBe('2026-01-15');

    const second = await generateScheduleForApplication(db, 200);

    expect(second.created).toBe(0);
    expect(
      (sqlite.prepare('SELECT COUNT(*) AS count FROM payments').get() as { count: number }).count
    ).toBe(3);
  });

  it('derives advance from property advance policy when application advance_amount is zero', async () => {
    const { sqlite, env } = setup();
    sqlite.exec(`UPDATE properties SET advance = '2 months' WHERE id = 11`);

    const result = await generateScheduleForApplication(env.DB!, 201);

    expect(result.first_due_date).toBe('2026-02-15');
    expect(result.created).toBe(3);

    const advance = sqlite
      .prepare(
        `SELECT amount, due_date FROM payments WHERE application_id = 201 AND charge_type = 'advance'`
      )
      .get() as { amount: number; due_date: string };

    expect(advance.amount).toBe(10000);
    expect(advance.due_date).toBe('2026-01-15');
  });

  it('skips the advance charge when property advance is None and no amount was captured', async () => {
    const { sqlite, env } = setup();

    const result = await generateScheduleForApplication(env.DB!, 201);

    expect(result.first_due_date).toBe('2026-02-15');
    expect(chargeRow(sqlite, 'advance')).toBeUndefined();
    expect(chargeRow(sqlite, 'deposit')?.generation_key).toBe('deposit:201');
  });
});

describe('confirm-booking integration', () => {
  it('generates the tenancy schedule when the booking is confirmed through the API', async () => {
    const { env } = setup();

    // Start from an accepted application so the real confirm route runs the
    // whole flow: state transition, room occupancy, and schedule generation.
    await env
      .DB!.prepare(
        `UPDATE applications SET status = 'accepted', confirmed_at = NULL WHERE id = 200`
      )
      .bind()
      .run();

    const confirmed = await app.request(
      'http://localhost/api/boarder/applications/200/confirm',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
        body: JSON.stringify({ payment_method: 'gcash' }),
      },
      env
    );

    expect(confirmed.status).toBe(200);

    const ledger = await app.request(
      'http://localhost/api/boarder/payments',
      { headers: { 'X-User-ID': '2' } },
      env
    );
    const body = (await ledger.json()) as {
      data: {
        charges: Array<{ charge_type: string; due_date: string }>;
        summary: { total_due: number };
      };
    };

    // deposit + advance (on move-in) + 1st month rent (next month).
    expect(body.data.charges).toHaveLength(3);
    expect(body.data.charges.map(charge => charge.charge_type).sort()).toEqual([
      'advance',
      'deposit',
      'rent',
    ]);
    expect(body.data.summary.total_due).toBe(1500 + 6500 + 6500);
  });
});

describe('boarder ledger routes', () => {
  it('lists only the caller’s charges with a live summary', async () => {
    const { env } = setup();
    await generateScheduleForApplication(env.DB!, 200);

    const response = await app.request(
      'http://localhost/api/boarder/payments',
      { headers: { 'X-User-ID': '2' } },
      env
    );
    const body = (await response.json()) as {
      data: {
        charges: Array<{ id: number; charge_type: string; status: string; is_overdue: boolean }>;
        summary: { total_due: number; overdue_count: number };
      };
    };

    expect(response.status).toBe(200);
    expect(body.data.charges).toHaveLength(3);
    expect(body.data.charges.map(charge => charge.charge_type)).toContain('deposit');
    expect(body.data.charges.every(charge => charge.is_overdue)).toBe(true);
    expect(body.data.summary.overdue_count).toBe(3);
    // deposit 1500 + advance 6500 + first month 6500 rent.
    expect(body.data.summary.total_due).toBe(1500 + 6500 + 6500);

    const otherBoarder = await app.request(
      'http://localhost/api/boarder/payments',
      { headers: { 'X-User-ID': '7' } },
      env
    );
    const otherBody = (await otherBoarder.json()) as {
      data: { charges: Array<{ id: number }>; summary: { total_due: number } };
    };

    expect(otherBody.data.charges.map(charge => charge.id)).not.toContain(body.data.charges[0].id);
  });

  it('hides another boarder’s charge behind a 404', async () => {
    const { sqlite, env } = setup();
    await generateScheduleForApplication(env.DB!, 200);
    const charge = chargeRow(sqlite, 'rent', '2026-02-15')!;

    const mine = await app.request(
      `http://localhost/api/boarder/payments/${charge.id}`,
      { headers: { 'X-User-ID': '2' } },
      env
    );
    const theirs = await app.request(
      `http://localhost/api/boarder/payments/${charge.id}`,
      { headers: { 'X-User-ID': '7' } },
      env
    );

    expect(mine.status).toBe(200);
    expect(theirs.status).toBe(404);
  });
});

describe('billing run', () => {
  it('marks overdue once, applies one flat late fee per charge and notifies the landlord once', async () => {
    const { sqlite, env } = setup();
    const db = env.DB!;
    // Only the tenancy under test is billed; the second confirmed tenancy in the
    // seed would otherwise generate its own charges and notices.
    sqlite.exec(`UPDATE applications SET status = 'ended' WHERE id = 201`);
    await generateScheduleForApplication(db, 200);

    const early = await runBillingJob(db, new Date('2026-01-16T00:00:00Z'));

    // Deposit/advance are still inside their 3-day grace window and rent is not due yet.
    expect(early.marked_overdue).toBe(0);
    expect(early.late_fees_applied).toBe(0);
    expect(early.overdue_notices).toBe(0);
    expect(
      (sqlite.prepare('SELECT COUNT(*) AS count FROM notifications').get() as { count: number })
        .count
    ).toBe(0);

    const late = await runBillingJob(db, new Date('2026-02-25T00:00:00Z'));

    expect(late.marked_overdue).toBe(3);
    expect(late.late_fees_applied).toBe(3);
    expect(late.overdue_notices).toBe(3);

    const fees = sqlite
      .prepare(
        `SELECT amount, due_date, generation_key FROM payments WHERE charge_type = 'late_fee'`
      )
      .all() as Array<{ amount: number; due_date: string; generation_key: string }>;

    expect(fees).toHaveLength(3);
    expect(fees.every(fee => fee.amount === 500)).toBe(true);
    expect(fees.every(fee => fee.due_date === '2026-02-25')).toBe(true);

    // A cron retry is a no-op: no second fee, no repeated reminder.
    const retry = await runBillingJob(db, new Date('2026-02-25T00:00:00Z'));

    expect(retry.late_fees_applied).toBe(0);
    expect(retry.overdue_notices).toBe(0);
    expect(retry.marked_overdue).toBe(0);
    expect(
      (
        sqlite
          .prepare(`SELECT COUNT(*) AS count FROM payments WHERE charge_type = 'late_fee'`)
          .get() as {
          count: number;
        }
      ).count
    ).toBe(3);

    // The only automatic notice is the landlord's, one per overdue boarder charge.
    const reminderTypes = sqlite
      .prepare('SELECT user_id, type, COUNT(*) AS count FROM notifications GROUP BY user_id, type')
      .all() as Array<{ user_id: number; type: string; count: number }>;

    expect(reminderTypes).toEqual([{ user_id: 3, type: 'payment_overdue_landlord', count: 3 }]);
  });

  it('never charges a late fee when the property sets it to zero', async () => {
    const { sqlite, env } = setup();
    const db = env.DB!;
    sqlite.exec('UPDATE properties SET late_fee_amount = 0 WHERE id = 10');
    sqlite.exec(`UPDATE applications SET status = 'ended' WHERE id = 201`);
    await generateScheduleForApplication(db, 200);

    const run = await runBillingJob(db, new Date('2026-02-25T00:00:00Z'));

    expect(run.marked_overdue).toBe(3);
    expect(run.late_fees_applied).toBe(0);
  });
});
