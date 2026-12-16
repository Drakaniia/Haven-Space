import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { runBillingJob } from '../src/features/payments/repositories/billing-run';
import { addMonthsClamped, manilaToday } from '../src/features/payments/repositories/helpers';
import { insertCharge, insertUtility, setup } from './payments-tracker.fixtures';

describe('late fee policy', () => {
  it('charges a percentage of the cycle base, including that cycle’s other charges (R8/D10)', async () => {
    const { pg, db, close } = await setup();
    try {
      await pg.exec(`UPDATE applications SET status = 'ended' WHERE id = 200`);
      const rentId = await insertCharge(pg, { dueDate: '2026-02-15' });
      await insertUtility(pg, '2026-02-20', 800);
      await pg.exec(
        `UPDATE properties SET late_fee_enabled = true, late_fee_type = 'percent', late_fee_percent = 5 WHERE id = 10`
      );

      const run = await runBillingJob(db, new Date('2026-03-01T00:00:00Z'));

      expect(run.late_fees_applied).toBe(2);

      const fee = (
        await pg.query<{ amount: number }>(
          `SELECT amount FROM payments WHERE charge_type = 'late_fee' AND generation_key = $1`,
          [`late_fee:${rentId}`]
        )
      ).rows[0];

      expect(Number(fee.amount)).toBe(365);
    } finally {
      await close();
    }
  });

  it('adds nothing when the property disables late fees (R7)', async () => {
    const { pg, db, close } = await setup();
    try {
      await pg.exec(`UPDATE applications SET status = 'ended' WHERE id = 200`);
      await insertCharge(pg, { dueDate: '2026-02-15' });
      await pg.exec(`UPDATE properties SET late_fee_enabled = false WHERE id = 10`);

      const run = await runBillingJob(db, new Date('2026-03-01T00:00:00Z'));

      expect(run.marked_overdue).toBe(1);
      expect(run.late_fees_applied).toBe(0);
    } finally {
      await close();
    }
  });
});

describe('overdue notices and reminders', () => {
  it('notifies the landlord once after grace and never the boarder (D17)', async () => {
    const { pg, db, close } = await setup();
    try {
      await pg.exec(`UPDATE applications SET status = 'ended' WHERE id = 200`);
      await insertCharge(pg, { dueDate: '2026-02-15' });

      const first = await runBillingJob(db, new Date('2026-03-01T00:00:00Z'));
      const retry = await runBillingJob(db, new Date('2026-03-01T00:00:00Z'));

      expect(first.overdue_notices).toBe(1);
      expect(retry.overdue_notices).toBe(0);

      const notices = (
        await pg.query<{ user_id: number; type: string; count: string }>(
          'SELECT user_id, type, COUNT(*) AS count FROM notifications GROUP BY user_id, type'
        )
      ).rows.map(r => ({ user_id: Number(r.user_id), type: r.type, count: Number(r.count) }));

      expect(notices).toEqual([{ user_id: 3, type: 'payment_overdue_landlord', count: 1 }]);
    } finally {
      await close();
    }
  });

  it('sends the manual reminder once per cycle (D14)', async () => {
    const { pg, env, close } = await setup();
    try {
      const chargeId = await insertCharge(pg, { dueDate: addMonthsClamped(manilaToday(), 1) });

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

      const notices = Number(
        (
          await pg.query<{ count: string }>(
            `SELECT COUNT(*) AS count FROM notifications WHERE type = 'payment_reminder'`
          )
        ).rows[0].count
      );

      expect(notices).toBe(1);
    } finally {
      await close();
    }
  });
});
