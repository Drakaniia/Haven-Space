import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import { runBillingJob } from '../src/features/payments/repositories/billing-run';
import { addMonthsClamped, manilaToday } from '../src/features/payments/repositories/helpers';
import { insertCharge, insertUtility, setup } from './payments-tracker.fixtures';

describe('late fee policy', () => {
  it('charges a percentage of the cycle base, including that cycle’s other charges (R8/D10)', async () => {
    const { sqlite, env } = setup();
    // The tenancy is ended so the nightly run only looks at the charges inserted
    // here — the point is the fee maths, not schedule generation.
    sqlite.exec(`UPDATE applications SET status = 'ended' WHERE id = 200`);
    const rentId = insertCharge(sqlite, { dueDate: '2026-02-15' });
    insertUtility(sqlite, '2026-02-20', 800);
    sqlite.exec(
      `UPDATE properties SET late_fee_enabled = 1, late_fee_type = 'percent', late_fee_percent = 5 WHERE id = 10`
    );

    const run = await runBillingJob(env.DB!, new Date('2026-03-01T00:00:00Z'));

    expect(run.late_fees_applied).toBe(2);

    const fee = sqlite
      .prepare(`SELECT amount FROM payments WHERE charge_type = 'late_fee' AND generation_key = ?`)
      .get(`late_fee:${rentId}`) as { amount: number };

    // 5% of (6,500 rent + 800 utility inside the cycle window).
    expect(fee.amount).toBe(365);
  });

  it('adds nothing when the property disables late fees (R7)', async () => {
    const { sqlite, env } = setup();
    sqlite.exec(`UPDATE applications SET status = 'ended' WHERE id = 200`);
    insertCharge(sqlite, { dueDate: '2026-02-15' });
    sqlite.exec(`UPDATE properties SET late_fee_enabled = 0 WHERE id = 10`);

    const run = await runBillingJob(env.DB!, new Date('2026-03-01T00:00:00Z'));

    expect(run.marked_overdue).toBe(1);
    expect(run.late_fees_applied).toBe(0);
  });
});

describe('overdue notices and reminders', () => {
  it('notifies the landlord once after grace and never the boarder (D17)', async () => {
    const { sqlite, env } = setup();
    sqlite.exec(`UPDATE applications SET status = 'ended' WHERE id = 200`);
    insertCharge(sqlite, { dueDate: '2026-02-15' });

    const first = await runBillingJob(env.DB!, new Date('2026-03-01T00:00:00Z'));
    const retry = await runBillingJob(env.DB!, new Date('2026-03-01T00:00:00Z'));

    expect(first.overdue_notices).toBe(1);
    expect(retry.overdue_notices).toBe(0);

    const notices = sqlite
      .prepare('SELECT user_id, type, COUNT(*) AS count FROM notifications GROUP BY user_id, type')
      .all() as Array<{ user_id: number; type: string; count: number }>;

    expect(notices).toEqual([{ user_id: 3, type: 'payment_overdue_landlord', count: 1 }]);
  });

  it('sends the manual reminder once per cycle (D14)', async () => {
    const { sqlite, env } = setup();
    const chargeId = insertCharge(sqlite, { dueDate: addMonthsClamped(manilaToday(), 1) });

    const first = await app.request(
      `http://localhost/api/landlord/charges/${chargeId}/remind`,
      { method: 'POST', headers: { 'X-User-ID': '3' } },
      env
    );
    const second = await app.request(
      `http://localhost/api/landlord/charges/${chargeId}/remind`,
      { method: 'POST', headers: { 'X-User-ID': '3' } },
      env
    );
    const secondBody = (await second.json()) as { code?: string };

    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    expect(secondBody.code).toBe('reminder_already_sent');

    const notices = sqlite
      .prepare(`SELECT COUNT(*) AS count FROM notifications WHERE type = 'payment_reminder'`)
      .get() as { count: number };

    expect(notices.count).toBe(1);
  });
});
