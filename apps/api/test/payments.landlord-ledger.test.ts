import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { generateScheduleForApplication } from '../src/features/payments/repositories/schedule';
import { setup, chargeRow } from './payments.fixtures';

describe('landlord ledger routes', () => {
  it('scopes the ledger to accessible properties and rejects other roles', async () => {
    const { db, env, close } = await setup();
    try {
      await generateScheduleForApplication(db, 200);

      const mine = await app.request(
        'http://localhost/api/landlord/payments?propertyId=10',
        { headers: { 'X-User-ID': '3' } },
        env
      );
      const mineBody = (await mine.json()) as {
        data: {
          charges: Array<{ charge_type: string; boarder_name: string }>;
          summary: { total_due: number };
          aging: { total_outstanding: number };
          collection: { month: string };
        };
      };

      expect(mine.status).toBe(200);
      expect(mineBody.data.charges).toHaveLength(3);
      expect(mineBody.data.charges[0].boarder_name).toBe('Benny Boarder');
      expect(mineBody.data.summary.total_due).toBe(1500 + 6500 + 6500);
      expect(mineBody.data.aging.total_outstanding).toBe(1500 + 6500 + 6500);

      const otherProperty = await app.request(
        'http://localhost/api/landlord/payments?propertyId=11',
        { headers: { 'X-User-ID': '3' } },
        env
      );
      const otherBody = (await otherProperty.json()) as { data: { charges: unknown[] } };

      expect(otherBody.data.charges).toHaveLength(0);

      const admin = await app.request(
        'http://localhost/api/landlord/payments',
        { headers: { 'X-User-ID': '5' } },
        env
      );
      const boarder = await app.request(
        'http://localhost/api/boarder/payments',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(admin.status).toBe(403);
      expect(boarder.status).toBe(403);
    } finally {
      await close();
    }
  });

  it('exports the ledger as CSV', async () => {
    const { db, env, close } = await setup();
    try {
      await generateScheduleForApplication(db, 200);

      const response = await app.request(
        'http://localhost/api/landlord/payments/export.csv',
        { headers: { 'X-User-ID': '3' } },
        env
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toContain('text/csv');

      const csv = await response.text();

      expect(csv).toContain('# Tracker — Flow House — all months');
      expect(csv).toContain('Boarder,Room,Move-in,Monthly rent,Current due date');
      expect(csv).toContain('# Charges — Flow House — all months');
      expect(csv).toContain(
        'Boarder,Charge,Due,Period,Amount,Late fee,Total,Status,Paid date,Method,Reference,Notes,Receipt'
      );
      expect(csv).toContain('Benny Boarder');

      const chargeSection = (csv.split('# Charges —')[1] ?? '').trim().split('\n').slice(1);

      expect(chargeSection).toHaveLength(4);
    } finally {
      await close();
    }
  });

  it('creates utility charges for a tenant and refuses rent or late fees', async () => {
    const { pg, env, close } = await setup();
    try {
      const utility = await app.request(
        'http://localhost/api/landlord/properties/10/charges',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({
            boarder_id: 2,
            charge_type: 'utility',
            amount: 800,
            due_date: '2026-03-01',
            description: 'Electricity — February',
          }),
        },
        env
      );

      expect(utility.status).toBe(201);
      expect((await chargeRow(pg, 'utility'))?.due_date).toBe('2026-03-01');

      const rent = await app.request(
        'http://localhost/api/landlord/properties/10/charges',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({
            boarder_id: 2,
            charge_type: 'rent',
            amount: 6500,
            due_date: '2026-03-01',
          }),
        },
        env
      );
      const foreignBoarder = await app.request(
        'http://localhost/api/landlord/properties/10/charges',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({
            boarder_id: 7,
            charge_type: 'utility',
            amount: 100,
            due_date: '2026-03-01',
          }),
        },
        env
      );

      expect(rent.status).toBe(400);
      expect(foreignBoarder.status).toBe(404);
    } finally {
      await close();
    }
  });

  it('upserts billing settings and generates the schedule on request', async () => {
    const { pg, env, close } = await setup();
    try {
      const patched = await app.request(
        'http://localhost/api/landlord/properties/10/billing-settings',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ late_fee_amount: 0, late_fee_grace_days: 5, water_cost: 250 }),
        },
        env
      );
      const patchedBody = (await patched.json()) as {
        data: { late_fee_amount: number; late_fee_grace_days: number; water_cost: number };
      };

      expect(patched.status).toBe(200);
      expect(patchedBody.data).toEqual({
        property_id: 10,
        late_fee_amount: 0,
        late_fee_grace_days: 5,
        late_fee_enabled: 1,
        late_fee_type: 'fixed',
        late_fee_percent: 0,
        electricity_cost: 800,
        water_cost: 250,
        internet_cost: 0,
      });

      const denied = await app.request(
        'http://localhost/api/landlord/properties/10/billing-settings',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '4' },
          body: JSON.stringify({ late_fee_amount: 100 }),
        },
        env
      );

      expect(denied.status).toBe(404);

      const generated = await app.request(
        'http://localhost/api/landlord/tenancies/200/billing',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ advance_amount: 3000, horizon_months: 2 }),
        },
        env
      );
      const generatedBody = (await generated.json()) as {
        data: { created: number; first_due_date: string };
      };

      expect(generated.status).toBe(200);
      expect(generatedBody.data.created).toBe(4);
      expect(generatedBody.data.first_due_date).toBe('2026-02-15');

      const advance = (
        await pg.query<{ amount: number }>(
          `SELECT amount FROM payments WHERE charge_type = 'advance'`
        )
      ).rows[0];

      expect(Number(advance.amount)).toBe(3000);
    } finally {
      await close();
    }
  });

  it('resolves a deposit and refuses a non-deposit charge', async () => {
    const { pg, db, env, close } = await setup();
    try {
      await generateScheduleForApplication(db, 200);
      const depositId = (await chargeRow(pg, 'deposit'))!.id;
      const rentId = (await chargeRow(pg, 'rent', '2026-02-15'))!.id;

      const resolved = await app.request(
        `http://localhost/api/landlord/charges/${depositId}/deposit-resolution`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ resolution: 'partial', amount: 900, reason: 'Damaged blinds' }),
        },
        env
      );

      expect(resolved.status).toBe(200);

      const row = (
        await pg.query<{
          deposit_resolution: string;
          deposit_resolution_amount: number;
          deposit_resolution_reason: string;
        }>(
          'SELECT deposit_resolution, deposit_resolution_amount, deposit_resolution_reason FROM payments WHERE id = $1',
          [depositId]
        )
      ).rows[0];

      expect(row.deposit_resolution).toBe('partial');
      expect(Number(row.deposit_resolution_amount)).toBe(900);

      const notADeposit = await app.request(
        `http://localhost/api/landlord/charges/${rentId}/deposit-resolution`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ resolution: 'refund', amount: 100, reason: 'nope' }),
        },
        env
      );

      expect(notADeposit.status).toBe(404);
    } finally {
      await close();
    }
  });
});
