import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { addMonthsClamped, manilaToday } from '../src/features/payments/repositories/helpers';
import { insertCharge, insertUtility, setup } from './payments-tracker.fixtures';

describe('recording a payment', () => {
  it('settles several charges at once and refuses an amount below the total (D11/D27)', async () => {
    const { pg, env, close } = await setup();
    try {
      const rentId = await insertCharge(pg, { dueDate: addMonthsClamped(manilaToday(), 1) });
      const utilityDue = addMonthsClamped(manilaToday(), 1);
      const utilityId = await insertUtility(pg, utilityDue, 800);

      const underpaid = await app.request(
        `http://localhost/api/landlord/charges/${rentId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({
            payment_method: 'gcash',
            reference_number: 'REF-1',
            proof_url: 'https://example.com/receipt.png',
            charge_ids: [rentId, utilityId],
            amount: 6000,
          }),
        },
        env
      );
      const underpaidBody = (await underpaid.json()) as { code?: string };

      expect(underpaid.status).toBe(422);
      expect(underpaidBody.code).toBe('amount_below_selected_total');

      const recorded = await app.request(
        `http://localhost/api/landlord/charges/${rentId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({
            payment_method: 'gcash',
            reference_number: 'REF-2',
            proof_url: 'https://example.com/receipt.png',
            charge_ids: [rentId, utilityId],
          }),
        },
        env
      );
      const body = (await recorded.json()) as {
        data: { amount: number; settled: number[] };
      };

      expect(recorded.status).toBe(201);
      expect(body.data.amount).toBe(7300);
      expect(body.data.settled.sort()).toEqual([rentId, utilityId].sort());

      const paid = Number(
        (
          await pg.query<{ count: string }>(
            `SELECT COUNT(*) AS count FROM payments WHERE status = 'paid'`
          )
        ).rows[0].count
      );

      expect(paid).toBe(2);
    } finally {
      await close();
    }
  });

  it('requires a receipt for non-cash and stores a custom method name (D12/D13)', async () => {
    const { pg, env, close } = await setup();
    try {
      const chargeId = await insertCharge(pg, { dueDate: addMonthsClamped(manilaToday(), 1) });

      const noReceipt = await app.request(
        `http://localhost/api/landlord/charges/${chargeId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ payment_method: 'card', reference_number: 'CARD-1' }),
        },
        env
      );

      expect(noReceipt.status).toBe(400);

      const missingLabel = await app.request(
        `http://localhost/api/landlord/charges/${chargeId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ payment_method: 'other', reference_number: 'X-1' }),
        },
        env
      );

      expect(missingLabel.status).toBe(400);

      const custom = await app.request(
        `http://localhost/api/landlord/charges/${chargeId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({
            payment_method: 'other',
            payment_method_label: 'Palawan Express',
            reference_number: 'PX-77',
            proof_url: 'https://example.com/receipt.png',
          }),
        },
        env
      );

      expect(custom.status).toBe(201);

      const row = (
        await pg.query<{ payment_method: string; payment_method_label: string }>(
          'SELECT payment_method, payment_method_label FROM payments WHERE id = $1',
          [chargeId]
        )
      ).rows[0];

      expect(row.payment_method).toBe('other');
      expect(row.payment_method_label).toBe('Palawan Express');

      const submission = (
        await pg.query<{ payment_method_label: string }>(
          'SELECT payment_method_label FROM payment_submissions LIMIT 1'
        )
      ).rows[0];

      expect(submission.payment_method_label).toBe('Palawan Express');
    } finally {
      await close();
    }
  });
});
