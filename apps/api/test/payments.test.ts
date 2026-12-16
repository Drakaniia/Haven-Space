import { describe, expect, it } from 'vitest';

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
import { setup, chargeRow } from './payments.fixtures';

describe('payments against a database that predates the migrations', () => {
  it('reports a stale schema as 503 database_schema_stale, not a bare 500', async () => {
    const { pg, env, close } = await setup();
    try {
      await pg.exec('ALTER TABLE payments DROP COLUMN charge_type');

      const response = await app.request(
        'http://localhost/api/landlord/payments',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(503);

      const body = (await response.json()) as { error: string; code?: string };

      expect(body.code).toBe('database_schema_stale');
      expect(body.error).toContain('db:migrate');
    } finally {
      await close();
    }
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
    const { pg, db, close } = await setup();
    try {
      const first = await generateScheduleForApplication(db, 200);

      expect(first.first_due_date).toBe('2026-02-15');
      expect(first.created).toBe(3);

      const rentRows = (
        await pg.query<{ due_date: string; amount: number; generation_key: string }>(
          `SELECT due_date, amount, generation_key FROM payments WHERE charge_type = 'rent' ORDER BY due_date`
        )
      ).rows;

      expect(rentRows.map(row => row.due_date)).toEqual(['2026-02-15']);
      expect(Number(rentRows[0].amount)).toBe(6500);
      expect(rentRows[0].generation_key).toBe('rent:200:2026-02-15');
      expect((await chargeRow(pg, 'deposit'))?.generation_key).toBe('deposit:200');
      expect((await chargeRow(pg, 'deposit'))?.due_date).toBe('2026-01-15');
      expect((await chargeRow(pg, 'advance'))?.generation_key).toBe('advance:200');
      expect((await chargeRow(pg, 'advance'))?.due_date).toBe('2026-01-15');

      const second = await generateScheduleForApplication(db, 200);

      expect(second.created).toBe(0);
      const countRes = await pg.query<{ count: string }>('SELECT COUNT(*) AS count FROM payments');
      expect(Number(countRes.rows[0].count)).toBe(3);
    } finally {
      await close();
    }
  });

  it('derives advance from property advance policy when application advance_amount is zero', async () => {
    const { pg, db, close } = await setup();
    try {
      await pg.exec(`UPDATE properties SET advance = '2 months' WHERE id = 11`);

      const result = await generateScheduleForApplication(db, 201);

      expect(result.first_due_date).toBe('2026-02-15');
      expect(result.created).toBe(3);

      const advance = (
        await pg.query<{ amount: number; due_date: string }>(
          `SELECT amount, due_date FROM payments WHERE application_id = 201 AND charge_type = 'advance'`
        )
      ).rows[0];

      expect(Number(advance.amount)).toBe(10000);
      expect(advance.due_date).toBe('2026-01-15');
    } finally {
      await close();
    }
  });

  it('skips the advance charge when property advance is None and no amount was captured', async () => {
    const { pg, db, close } = await setup();
    try {
      const result = await generateScheduleForApplication(db, 201);

      expect(result.first_due_date).toBe('2026-02-15');
      expect(await chargeRow(pg, 'advance')).toBeUndefined();
      expect((await chargeRow(pg, 'deposit'))?.generation_key).toBe('deposit:201');
    } finally {
      await close();
    }
  });
});

describe('confirm-booking integration', () => {
  it('generates the tenancy schedule when the booking is confirmed through the API', async () => {
    const { pg, env, close } = await setup();
    try {
      await pg.exec(
        `UPDATE applications SET status = 'accepted', confirmed_at = NULL WHERE id = 200`
      );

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

      expect(body.data.charges).toHaveLength(3);
      expect(body.data.charges.map(charge => charge.charge_type).sort()).toEqual([
        'advance',
        'deposit',
        'rent',
      ]);
      expect(body.data.summary.total_due).toBe(1500 + 6500 + 6500);
    } finally {
      await close();
    }
  });
});

describe('boarder ledger routes', () => {
  it('lists only the caller’s charges with a live summary', async () => {
    const { db, env, close } = await setup();
    try {
      await generateScheduleForApplication(db, 200);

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
      expect(body.data.summary.total_due).toBe(1500 + 6500 + 6500);

      const otherBoarder = await app.request(
        'http://localhost/api/boarder/payments',
        { headers: { 'X-User-ID': '7' } },
        env
      );
      const otherBody = (await otherBoarder.json()) as {
        data: { charges: Array<{ id: number }>; summary: { total_due: number } };
      };

      expect(otherBody.data.charges.map(charge => charge.id)).not.toContain(
        body.data.charges[0].id
      );
    } finally {
      await close();
    }
  });

  it('hides another boarder’s charge behind a 404', async () => {
    const { pg, db, env, close } = await setup();
    try {
      await generateScheduleForApplication(db, 200);
      const charge = (await chargeRow(pg, 'rent', '2026-02-15'))!;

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
    } finally {
      await close();
    }
  });
});

describe('billing run', () => {
  it('marks overdue once, applies one flat late fee per charge and notifies the landlord once', async () => {
    const { pg, db, close } = await setup();
    try {
      await pg.exec(`UPDATE applications SET status = 'ended' WHERE id = 201`);
      await generateScheduleForApplication(db, 200);

      const early = await runBillingJob(db, new Date('2026-01-16T00:00:00Z'));

      expect(early.marked_overdue).toBe(0);
      expect(early.late_fees_applied).toBe(0);
      expect(early.overdue_notices).toBe(0);
      expect(
        Number(
          (await pg.query<{ count: string }>('SELECT COUNT(*) AS count FROM notifications')).rows[0]
            .count
        )
      ).toBe(0);

      const late = await runBillingJob(db, new Date('2026-02-25T00:00:00Z'));

      expect(late.marked_overdue).toBe(3);
      expect(late.late_fees_applied).toBe(3);
      expect(late.overdue_notices).toBe(3);

      const fees = (
        await pg.query<{ amount: number; due_date: string; generation_key: string }>(
          `SELECT amount, due_date, generation_key FROM payments WHERE charge_type = 'late_fee'`
        )
      ).rows;

      expect(fees).toHaveLength(3);
      expect(fees.every(fee => Number(fee.amount) === 500)).toBe(true);
      expect(fees.every(fee => fee.due_date === '2026-02-25')).toBe(true);

      const retry = await runBillingJob(db, new Date('2026-02-25T00:00:00Z'));

      expect(retry.late_fees_applied).toBe(0);
      expect(retry.overdue_notices).toBe(0);
      expect(retry.marked_overdue).toBe(0);
      expect(
        Number(
          (
            await pg.query<{ count: string }>(
              `SELECT COUNT(*) AS count FROM payments WHERE charge_type = 'late_fee'`
            )
          ).rows[0].count
        )
      ).toBe(3);

      const reminderTypes = (
        await pg.query<{ user_id: number; type: string; count: string }>(
          'SELECT user_id, type, COUNT(*) AS count FROM notifications GROUP BY user_id, type'
        )
      ).rows.map(r => ({ user_id: Number(r.user_id), type: r.type, count: Number(r.count) }));

      expect(reminderTypes).toEqual([{ user_id: 3, type: 'payment_overdue_landlord', count: 3 }]);
    } finally {
      await close();
    }
  });

  it('never charges a late fee when the property sets it to zero', async () => {
    const { pg, db, close } = await setup();
    try {
      await pg.exec('UPDATE properties SET late_fee_amount = 0 WHERE id = 10');
      await pg.exec(`UPDATE applications SET status = 'ended' WHERE id = 201`);
      await generateScheduleForApplication(db, 200);

      const run = await runBillingJob(db, new Date('2026-02-25T00:00:00Z'));

      expect(run.marked_overdue).toBe(3);
      expect(run.late_fees_applied).toBe(0);
    } finally {
      await close();
    }
  });
});
