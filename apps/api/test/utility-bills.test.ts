import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import app from '../src/index';
import {
  reconcileShare,
  splitEqually,
} from '../src/features/payments/repositories/utility-bill-math';
import { createTestDb } from './pg';

async function setup(): Promise<{
  pg: PGlite;
  db: Database;
  env: Env;
  close: () => Promise<void>;
}> {
  const { pg, db, close } = await createTestDb();
  await pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified, account_status, boarder_status)
    VALUES
      (2, 'Ana', 'One', 'a@example.com', 'h', 'boarder', true, true, 'active', 'confirmed'),
      (3, 'Lara', 'Landlord', 'l@example.com', 'h', 'landlord', true, true, 'active', NULL),
      (4, 'Rival', 'Landlord', 'r@example.com', 'h', 'landlord', true, true, 'active', NULL),
      (8, 'Ben', 'Two', 'b@example.com', 'h', 'boarder', true, true, 'active', 'confirmed'),
      (9, 'Cai', 'Three', 'c@example.com', 'h', 'boarder', true, true, 'active', 'confirmed'),
      (10, 'Dee', 'Leaving', 'd@example.com', 'h', 'boarder', true, true, 'active', 'confirmed'),
      (11, 'Eli', 'Gone', 'e@example.com', 'h', 'boarder', true, true, 'active', NULL);
    INSERT INTO addresses (id, address_line_1, city, province) VALUES (5, '1 St', 'Manila', 'NCR'), (6, '2 St', 'Cebu', 'Cebu');
    INSERT INTO properties (id, landlord_id, address_id, title, price, deposit, listing_moderation_status, status)
    VALUES (10, 3, 5, 'Flow House', 6500, 1500, 'published', 'available'),
           (11, 4, 6, 'Rival House', 5000, 1000, 'published', 'available');
    INSERT INTO rooms (id, property_id, landlord_id, room_number, title, price, deposit, capacity, occupied, status)
    VALUES (100, 10, 3, 'A1', 'A1', 6500, 1500, 2, 1, 'occupied'),
           (102, 10, 3, 'B2', 'B2', 5000, 1000, 2, 2, 'occupied'),
           (103, 10, 3, 'C3', 'C3', 5000, 1000, 1, 1, 'occupied');
    INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status, advance_amount, created_at, confirmed_at, leave_request_status, intended_leave_date, deleted_at)
    VALUES
      (200, 2, 3, 100, 'x', 'confirmed', 0, '2025-11-01 08:00:00+00', '2025-11-01 08:00:00+00', 'none', NULL, NULL),
      (210, 8, 3, 102, 'x', 'confirmed', 0, '2025-11-01 08:00:00+00', '2025-11-01 08:00:00+00', 'none', NULL, NULL),
      (211, 9, 3, 103, 'x', 'confirmed', 0, '2026-01-15 08:00:00+00', '2026-01-15 08:00:00+00', 'none', NULL, NULL),
      (212, 10, 3, 102, 'x', 'confirmed', 0, '2025-11-01 08:00:00+00', '2025-11-01 08:00:00+00', 'approved', '2026-01-20', NULL),
      (213, 11, 3, 100, 'x', 'ended', 0, '2025-06-01 08:00:00+00', '2025-06-01 08:00:00+00', 'approved', '2025-12-01', '2025-12-01 08:00:00+00');

    SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT MAX(id) FROM users));
    SELECT setval(pg_get_serial_sequence('addresses', 'id'), (SELECT MAX(id) FROM addresses));
    SELECT setval(pg_get_serial_sequence('properties', 'id'), (SELECT MAX(id) FROM properties));
    SELECT setval(pg_get_serial_sequence('rooms', 'id'), (SELECT MAX(id) FROM rooms));
    SELECT setval(pg_get_serial_sequence('applications', 'id'), (SELECT MAX(id) FROM applications));
  `);
  return {
    pg,
    db,
    env: { APP_ENV: 'test', APP_ORIGIN: 'http://localhost', JWT_SECRET: 's', TEST_DB: db } as Env,
    close,
  };
}

const call = (env: Env, method: string, path: string, user: string, body?: object) =>
  app.request(
    `http://localhost${path}`,
    {
      method,
      headers: { 'Content-Type': 'application/json', 'X-User-ID': user },
      body: body ? JSON.stringify(body) : undefined,
    },
    env
  );

const draftBody = {
  category: 'electricity',
  title: 'January electricity',
  total: 1000,
  period_start: '2026-01-01',
  period_end: '2026-01-31',
  due_date: '2099-02-10',
  allocation_method: 'equal',
};

async function publishedBill(env: Env, extra: object = {}): Promise<number> {
  const draft = await call(env, 'POST', '/api/landlord/properties/10/utility-bills', '3', {
    ...draftBody,
    tenants: [{ boarder_id: 10, included: false, exclusion_reason: 'Moved out mid-month' }],
    ...extra,
  });
  expect(draft.status).toBe(201);
  const id = ((await draft.json()) as { data: { bill: { id: number } } }).data.bill.id;
  const published = await call(env, 'POST', `/api/landlord/utility-bills/${id}/publish`, '3', {
    collected_on: '2026-02-01',
  });
  expect(published.status).toBe(200);
  return id;
}

const shares = async (pg: PGlite, billId: number) =>
  (
    await pg.query<{ boarder_id: number; amount: number; status: string; description: string }>(
      'SELECT boarder_id, amount, status, description FROM payments WHERE utility_bill_id = $1 ORDER BY id',
      [billId]
    )
  ).rows.map(r => ({ ...r, boarder_id: Number(r.boarder_id), amount: Number(r.amount) }));

describe('utility bill math', () => {
  it('splits per tenant to the centavo', () => {
    expect(splitEqually(100000, 3)).toEqual([33334, 33333, 33333]);
    expect(splitEqually(120000, 5)).toEqual([24000, 24000, 24000, 24000, 24000]);
  });

  it('turns a raise on a paid share into an extra charge and a cut into a refund', () => {
    expect(
      reconcileShare({ targetCents: 500, paidCents: 300, refundedCents: 0, open: [] }).createCents
    ).toBe(200);
    expect(
      reconcileShare({ targetCents: 100, paidCents: 300, refundedCents: 0, open: [] })
        .refundDueCents
    ).toBe(200);
    expect(
      reconcileShare({
        targetCents: 100,
        paidCents: 0,
        refundedCents: 0,
        open: [{ id: 1, amountCents: 300, status: 'awaiting_verification' }],
      }).blocked
    ).toBe(true);
  });
});

describe('utility bills API', () => {
  it('lists tenants overlapping the period and flags mid-period ones', async () => {
    const { env, close } = await setup();
    try {
      const response = await call(
        env,
        'GET',
        '/api/landlord/properties/10/utility-bill-tenants?periodStart=2026-01-01&periodEnd=2026-01-31',
        '3'
      );
      const tenants = (
        (await response.json()) as {
          data: { tenants: Array<{ boarder_id: number; mid_period: boolean }> };
        }
      ).data.tenants;
      expect(tenants.map(t => [t.boarder_id, t.mid_period])).toEqual([
        [2, false],
        [8, false],
        [9, true],
        [10, true],
      ]);
      const rival = await call(
        env,
        'GET',
        '/api/landlord/properties/10/utility-bill-tenants?periodStart=2026-01-01&periodEnd=2026-01-31',
        '4'
      );
      expect(rival.status).toBe(404);
    } finally {
      await close();
    }
  });

  it('publishes equal shares to included tenants only and notifies them', async () => {
    const { pg, env, close } = await setup();
    try {
      const id = await publishedBill(env);
      expect((await shares(pg, id)).map(s => [s.boarder_id, s.amount])).toEqual([
        [2, 333.34],
        [8, 333.33],
        [9, 333.33],
      ]);
      const notified = (
        await pg.query<{ user_id: number }>(
          "SELECT user_id FROM notifications WHERE type = 'utility_bill' ORDER BY user_id"
        )
      ).rows;
      expect(notified.map(n => Number(n.user_id))).toEqual([2, 8, 9]);

      const mine = await call(env, 'GET', '/api/boarder/utility-bills', '8');
      const bills = (
        (await mine.json()) as {
          data: { bills: Array<{ share: { amount: number; status: string } }> };
        }
      ).data.bills;
      expect(bills).toHaveLength(1);
      expect(bills[0].share).toMatchObject({ amount: 333.33, status: 'unpaid' });
      const excluded = await call(env, 'GET', '/api/boarder/utility-bills', '10');
      expect(((await excluded.json()) as { data: { bills: unknown[] } }).data.bills).toHaveLength(
        0
      );

      expect((await call(env, 'GET', `/api/landlord/utility-bills/${id}`, '4')).status).toBe(404);
    } finally {
      await close();
    }
  });

  it('requires an exclusion reason and manual shares that add up', async () => {
    const { env, close } = await setup();
    try {
      const noReason = await call(env, 'POST', '/api/landlord/properties/10/utility-bills', '3', {
        ...draftBody,
        tenants: [{ boarder_id: 10, included: false }],
      });
      const id = ((await noReason.json()) as { data: { bill: { id: number } } }).data.bill.id;
      const publish = await call(env, 'POST', `/api/landlord/utility-bills/${id}/publish`, '3', {});
      expect(publish.status).toBe(422);

      const manual = await call(env, 'PATCH', `/api/landlord/utility-bills/${id}`, '3', {
        ...draftBody,
        allocation_method: 'manual',
        tenants: [
          { boarder_id: 2, amount: 500 },
          { boarder_id: 8, amount: 200 },
          { boarder_id: 9, amount: 200 },
          { boarder_id: 10, included: false, exclusion_reason: 'Away' },
        ],
      });
      expect(manual.status).toBe(200);
      const mismatch = await call(
        env,
        'POST',
        `/api/landlord/utility-bills/${id}/publish`,
        '3',
        {}
      );
      expect(mismatch.status).toBe(422);
      expect(((await mismatch.json()) as { error: string }).error).toContain('add up');
    } finally {
      await close();
    }
  });

  it('corrects a published bill without rewriting paid history', async () => {
    const { pg, env, close } = await setup();
    try {
      const id = await publishedBill(env);
      await pg.query(
        "UPDATE payments SET status = 'paid' WHERE utility_bill_id = $1 AND boarder_id = 2",
        [id]
      );

      const preview = await call(env, 'PATCH', `/api/landlord/utility-bills/${id}`, '3', {
        total: 1500,
        dry_run: true,
      });
      const changes = (
        (await preview.json()) as {
          data: { changes: Array<{ boarder_id: number; action: string }> };
        }
      ).data.changes;
      expect(changes.find(c => c.boarder_id === 2)?.action).toBe('extra_charge');
      expect(await shares(pg, id)).toHaveLength(3);

      expect(
        (await call(env, 'PATCH', `/api/landlord/utility-bills/${id}`, '3', { total: 1500 })).status
      ).toBe(200);
      expect((await shares(pg, id)).map(s => [s.boarder_id, s.amount, s.status])).toEqual([
        [2, 333.34, 'paid'],
        [8, 500, 'pending'],
        [9, 500, 'pending'],
        [2, 166.66, 'pending'],
      ]);

      const drop = await call(env, 'PATCH', `/api/landlord/utility-bills/${id}`, '3', {
        tenants: [
          { boarder_id: 2, included: false, exclusion_reason: 'Billed in error' },
          { boarder_id: 10, included: false, exclusion_reason: 'Moved out mid-month' },
        ],
      });
      const detail = (
        (await drop.json()) as {
          data: { tenants: Array<{ boarder_id: number; refund_due_cents: number }> };
        }
      ).data;
      expect(detail.tenants.find(t => t.boarder_id === 2)?.refund_due_cents).toBe(33334);
      expect(
        (await shares(pg, id)).find(s => s.boarder_id === 2 && s.amount === 166.66)?.status
      ).toBe('cancelled');
      expect(
        (await call(env, 'POST', `/api/landlord/utility-bills/${id}/tenants/2/refunded`, '3'))
          .status
      ).toBe(200);
      expect(
        (await call(env, 'POST', `/api/landlord/utility-bills/${id}/tenants/2/refunded`, '3'))
          .status
      ).toBe(409);
    } finally {
      await close();
    }
  });

  it('blocks a correction that would move a share under review', async () => {
    const { pg, env, close } = await setup();
    try {
      const id = await publishedBill(env);
      const charge = (await shares(pg, id))[1];
      const chargeId = (
        await pg.query<{ id: number }>(
          'SELECT id FROM payments WHERE utility_bill_id = $1 AND boarder_id = 8',
          [id]
        )
      ).rows[0].id;
      const claim = await call(env, 'POST', `/api/boarder/payments/${chargeId}/submissions`, '8', {
        payment_method: 'cash',
      });
      expect(claim.status).toBeLessThan(300);
      expect(charge.boarder_id).toBe(8);
      const blocked = await call(env, 'PATCH', `/api/landlord/utility-bills/${id}`, '3', {
        total: 900,
      });
      expect(blocked.status).toBe(409);
    } finally {
      await close();
    }
  });

  it('cancels open shares and records manual collections at publish', async () => {
    const { pg, env, close } = await setup();
    try {
      const id = await publishedBill(env, {
        collection_mode: 'cash',
        tenants: [
          { boarder_id: 2, collected: true },
          { boarder_id: 10, included: false, exclusion_reason: 'Moved out' },
        ],
      });
      expect((await shares(pg, id)).map(s => s.status)).toEqual(['paid', 'pending', 'pending']);
      expect(
        (await call(env, 'POST', `/api/landlord/utility-bills/${id}/cancel`, '3', {})).status
      ).toBe(400);
      expect(
        (
          await call(env, 'POST', `/api/landlord/utility-bills/${id}/cancel`, '3', {
            reason: 'Wrong meter',
          })
        ).status
      ).toBe(200);
      expect((await shares(pg, id)).map(s => s.status)).toEqual(['paid', 'cancelled', 'cancelled']);
      expect((await call(env, 'DELETE', `/api/landlord/utility-bills/${id}`, '3')).status).toBe(
        409
      );
    } finally {
      await close();
    }
  });

  it('only accepts the payment methods the bill allows', async () => {
    const { pg, env, close } = await setup();
    try {
      const chargeFor = async (billId: number) =>
        (
          await pg.query<{ id: number }>(
            'SELECT id FROM payments WHERE utility_bill_id = $1 AND boarder_id = 8',
            [billId]
          )
        ).rows[0].id;
      const pay = (chargeId: number, body: object) =>
        call(env, 'POST', `/api/boarder/payments/${chargeId}/submissions`, '8', body);

      const cashBill = await chargeFor(await publishedBill(env, { collection_mode: 'cash' }));
      const detail = await call(env, 'GET', `/api/boarder/payments/${cashBill}`, '8');
      expect(
        ((await detail.json()) as { data: { collection_mode: string } }).data.collection_mode
      ).toBe('cash');
      const online = await pay(cashBill, { payment_method: 'gcash', reference_number: 'R1' });
      expect(online.status).toBe(400);
      expect((await pay(cashBill, { payment_method: 'cash' })).status).toBeLessThan(300);

      const onlineBill = await chargeFor(await publishedBill(env, { collection_mode: 'online' }));
      expect((await pay(onlineBill, { payment_method: 'cash' })).status).toBe(400);
      expect(
        (await pay(onlineBill, { payment_method: 'gcash', reference_number: 'R2' })).status
      ).toBeLessThan(300);
    } finally {
      await close();
    }
  });
});
