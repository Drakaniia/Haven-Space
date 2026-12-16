import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { addMonthsClamped, manilaToday } from '../src/features/payments/repositories/helpers';
import { insertCharge, setup, tracker } from './payments-tracker.fixtures';

describe('next due date', () => {
  it('keeps the original due day with a reason on late payment and creates next month automatically', async () => {
    const { pg, env, close } = await setup();
    try {
      const due = '2026-11-30';
      const paidDate = '2026-12-03';
      const overdueId = await insertCharge(pg, { dueDate: due });

      const response = await app.request(
        `http://localhost/api/landlord/charges/${overdueId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ payment_method: 'cash', paid_date: paidDate }),
        },
        env
      );
      const body = (await response.json()) as { data: { next_due_date: string } };

      expect(response.status).toBe(201);
      expect(body.data.next_due_date).toBe('2026-12-30');

      const settled = (
        await pg.query<{ status: string; due_date: string }>(
          'SELECT status, due_date FROM payments WHERE id = $1',
          [overdueId]
        )
      ).rows[0];

      expect(settled.status).toBe('paid');
      expect(settled.due_date).toBe(due);

      const nextRow = (
        await pg.query<{
          due_date: string;
          period_start: string;
          period_end: string;
          notes: string | null;
          generation_key: string;
        }>(
          `SELECT due_date, period_start, period_end, notes, generation_key FROM payments WHERE application_id = 200 AND status = 'pending'`
        )
      ).rows[0];

      expect(nextRow.due_date).toBe('2026-12-30');
      expect(nextRow.generation_key).toBe('rent:200:2026-12-30');
      expect(nextRow.notes).toContain('late payment');

      const trackerResponse = await tracker(env);

      expect(trackerResponse.rows[0].next_due_date).toBe('2026-12-30');
    } finally {
      await close();
    }
  });

  it('anchors next month on the payment date when paid on or before due date', async () => {
    const { pg, env, close } = await setup();
    try {
      const due = '2026-12-25';
      const paidDate = '2026-12-24';
      const rentId = await insertCharge(pg, { dueDate: due });

      const response = await app.request(
        `http://localhost/api/landlord/charges/${rentId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ payment_method: 'cash', paid_date: paidDate }),
        },
        env
      );
      const body = (await response.json()) as { data: { next_due_date: string } };

      expect(response.status).toBe(201);
      expect(body.data.next_due_date).toBe('2027-01-24');

      const nextRow = (
        await pg.query<{
          due_date: string;
          period_start: string;
          period_end: string;
          notes: string | null;
        }>(
          `SELECT due_date, period_start, period_end, notes FROM payments WHERE application_id = 200 AND status = 'pending'`
        )
      ).rows[0];

      expect(nextRow.due_date).toBe('2027-01-24');
      expect(nextRow.period_start).toBe('2026-12-24');
      expect(nextRow.period_end).toBe('2027-01-24');
      expect(nextRow.notes).toBeNull();
    } finally {
      await close();
    }
  });

  it('advances to the following month when paid a full cycle ahead', async () => {
    const { pg, env, close } = await setup();
    try {
      const rentId = await insertCharge(pg, { dueDate: '2026-12-28' });

      const response = await app.request(
        `http://localhost/api/landlord/charges/${rentId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ payment_method: 'cash', paid_date: '2026-11-28' }),
        },
        env
      );
      const body = (await response.json()) as { data: { next_due_date: string } };

      expect(response.status).toBe(201);
      expect(body.data.next_due_date).toBe('2027-01-28');

      const nextRow = (
        await pg.query<{ due_date: string; period_start: string; period_end: string }>(
          `SELECT due_date, period_start, period_end FROM payments WHERE application_id = 200 AND status = 'pending'`
        )
      ).rows[0];

      expect(nextRow.due_date).toBe('2027-01-28');
      expect(nextRow.period_start).toBe('2026-12-28');
      expect(nextRow.period_end).toBe('2027-01-28');
    } finally {
      await close();
    }
  });

  it('does not create a next rent bill past an approved move-out date', async () => {
    const { pg, env, close } = await setup();
    try {
      await pg.exec(
        `UPDATE applications SET leave_request_status = 'approved', intended_leave_date = '2026-12-10' WHERE id = 200`
      );
      const rentId = await insertCharge(pg, { dueDate: '2026-11-30' });

      const response = await app.request(
        `http://localhost/api/landlord/charges/${rentId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ payment_method: 'cash', paid_date: '2026-11-30' }),
        },
        env
      );

      expect(response.status).toBe(201);
      const openCount = Number(
        (
          await pg.query<{ count: string }>(
            `SELECT COUNT(*) AS count FROM payments WHERE application_id = 200 AND status = 'pending'`
          )
        ).rows[0].count
      );

      expect(openCount).toBe(0);
    } finally {
      await close();
    }
  });

  it('accepts an explicit next due date and refuses a silent past one (R5)', async () => {
    const { pg, env, close } = await setup();
    try {
      const chargeId = await insertCharge(pg, { dueDate: addMonthsClamped(manilaToday(), 1) });
      const explicit = addMonthsClamped(manilaToday(), 2);

      await app.request(
        `http://localhost/api/landlord/charges/${chargeId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ payment_method: 'cash', next_due_date: explicit }),
        },
        env
      );

      const manual = await app.request(
        'http://localhost/api/landlord/tenancies/200/next-due-date',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ next_due_date: addMonthsClamped(manilaToday(), 3) }),
        },
        env
      );

      expect(manual.status).toBe(200);

      const anchor = (
        await pg.query<{ next_due_date: string }>(
          'SELECT next_due_date FROM applications WHERE id = 200'
        )
      ).rows[0];

      expect(anchor.next_due_date).toBe(addMonthsClamped(manilaToday(), 3));

      const past = await app.request(
        'http://localhost/api/landlord/tenancies/200/next-due-date',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ next_due_date: '2020-01-01' }),
        },
        env
      );

      expect(past.status).toBe(400);

      const confirmedPast = await app.request(
        'http://localhost/api/landlord/tenancies/200/next-due-date',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ next_due_date: '2020-01-01', confirm_past: true }),
        },
        env
      );

      expect(confirmedPast.status).toBe(200);

      const denied = await app.request(
        'http://localhost/api/landlord/tenancies/200/next-due-date',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '4' },
          body: JSON.stringify({ next_due_date: addMonthsClamped(manilaToday(), 2) }),
        },
        env
      );

      expect(denied.status).toBe(404);
    } finally {
      await close();
    }
  });
});
