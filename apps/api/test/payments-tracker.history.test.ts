import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { addMonthsClamped, manilaToday } from '../src/features/payments/repositories/helpers';
import { insertCharge, insertUtility, setup } from './payments-tracker.fixtures';

describe('history and export', () => {
  it('returns every charge for one tenancy (D16)', async () => {
    const { pg, env, close } = await setup();
    try {
      const rentId = await insertCharge(pg, { dueDate: addMonthsClamped(manilaToday(), 1) });
      await insertUtility(pg, addMonthsClamped(manilaToday(), 1), 800);

      const response = await app.request(
        'http://localhost/api/landlord/tenancies/200/payment-history',
        { headers: { 'X-User-ID': '3' } },
        env
      );
      const body = (await response.json()) as {
        data: { tenancy: { boarder_name: string }; charges: Array<{ id: number }> };
      };

      expect(response.status).toBe(200);
      expect(body.data.tenancy.boarder_name).toBe('Benny Boarder');
      expect(body.data.charges.map(charge => charge.id).sort()).toEqual(
        [rentId, rentId + 1].sort()
      );

      const denied = await app.request(
        'http://localhost/api/landlord/tenancies/200/payment-history',
        { headers: { 'X-User-ID': '4' } },
        env
      );

      expect(denied.status).toBe(404);
    } finally {
      await close();
    }
  });

  it('exports the tracker rows and the charge detail in one file (D29)', async () => {
    const { pg, env, close } = await setup();
    try {
      const month = manilaToday().slice(0, 7);
      await insertCharge(pg, { dueDate: `${month}-05` });

      const response = await app.request(
        `http://localhost/api/landlord/payments/export.csv?month=${month}`,
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(200);

      const csv = await response.text();

      expect(csv).toContain('# Tracker —');
      expect(csv).toContain('# Charges —');
      expect(csv).toContain('Boarder,Room,Move-in,Monthly rent,Current due date');
      expect(csv).toContain('Benny Boarder');
      expect(csv).toContain('A1 · 2/4');
    } finally {
      await close();
    }
  });
});
