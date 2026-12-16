import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import { addMonthsClamped, manilaToday } from '../src/features/payments/repositories/helpers';
import { insertCharge, setup, tracker } from './payments-tracker.fixtures';

describe('next due date', () => {
  it('keeps the original due day with a reason on late payment and creates next month automatically', async () => {
    const { sqlite, env } = setup();
    const due = '2026-11-30';
    const paidDate = '2026-12-03';
    const overdueId = insertCharge(sqlite, { dueDate: due });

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
    // Due Nov 30, paid late Dec 3 -> next due stays on Dec 30 (not Jan 3).
    expect(body.data.next_due_date).toBe('2026-12-30');

    const settled = sqlite
      .prepare('SELECT status, due_date FROM payments WHERE id = ?')
      .get(overdueId) as { status: string; due_date: string };

    expect(settled.status).toBe('paid');
    expect(settled.due_date).toBe(due);

    const nextRow = sqlite
      .prepare(
        `SELECT due_date, period_start, period_end, notes, generation_key FROM payments WHERE application_id = 200 AND status = 'pending'`
      )
      .get() as {
      due_date: string;
      period_start: string;
      period_end: string;
      notes: string | null;
      generation_key: string;
    };

    expect(nextRow.due_date).toBe('2026-12-30');
    expect(nextRow.generation_key).toBe('rent:200:2026-12-30');
    expect(nextRow.notes).toContain('late payment');

    const trackerResponse = await tracker(env);

    expect(trackerResponse.rows[0].next_due_date).toBe('2026-12-30');
  });

  it('anchors next month on the payment date when paid on or before due date', async () => {
    const { sqlite, env } = setup();
    const due = '2026-12-25';
    const paidDate = '2026-12-24';
    const rentId = insertCharge(sqlite, { dueDate: due });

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

    const nextRow = sqlite
      .prepare(
        `SELECT due_date, period_start, period_end, notes FROM payments WHERE application_id = 200 AND status = 'pending'`
      )
      .get() as {
      due_date: string;
      period_start: string;
      period_end: string;
      notes: string | null;
    };

    expect(nextRow.due_date).toBe('2027-01-24');
    expect(nextRow.period_start).toBe('2026-12-24');
    expect(nextRow.period_end).toBe('2027-01-24');
    expect(nextRow.notes).toBeNull();
  });

  it('advances to the following month when paid a full cycle ahead', async () => {
    const { sqlite, env } = setup();
    const rentId = insertCharge(sqlite, { dueDate: '2026-12-28' });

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

    const nextRow = sqlite
      .prepare(
        `SELECT due_date, period_start, period_end FROM payments WHERE application_id = 200 AND status = 'pending'`
      )
      .get() as { due_date: string; period_start: string; period_end: string };

    expect(nextRow.due_date).toBe('2027-01-28');
    expect(nextRow.period_start).toBe('2026-12-28');
    expect(nextRow.period_end).toBe('2027-01-28');
  });

  it('does not create a next rent bill past an approved move-out date', async () => {
    const { sqlite, env } = setup();
    sqlite
      .prepare(
        `UPDATE applications SET leave_request_status = 'approved', intended_leave_date = '2026-12-10' WHERE id = 200`
      )
      .run();
    const rentId = insertCharge(sqlite, { dueDate: '2026-11-30' });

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
    const openCount = (
      sqlite
        .prepare(
          `SELECT COUNT(*) AS count FROM payments WHERE application_id = 200 AND status = 'pending'`
        )
        .get() as { count: number }
    ).count;

    expect(openCount).toBe(0);
  });

  it('accepts an explicit next due date and refuses a silent past one (R5)', async () => {
    const { sqlite, env } = setup();
    const chargeId = insertCharge(sqlite, { dueDate: addMonthsClamped(manilaToday(), 1) });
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

    const anchor = sqlite
      .prepare('SELECT next_due_date FROM applications WHERE id = 200')
      .get() as { next_due_date: string };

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
  });
});
