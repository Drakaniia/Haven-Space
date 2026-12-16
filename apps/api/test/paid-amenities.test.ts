import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import app from '../src/index';
import { runBillingJob } from '../src/features/payments/repositories/billing-run';
import { endApprovedLeaveNow } from '../src/features/tenancy/repositories/approval';
import { createTestDb } from './pg';

async function setup(): Promise<{
  pg: PGlite;
  db: Database;
  env: Env;
  close: () => Promise<void>;
}> {
  const { pg, db, close } = await createTestDb();
  await pg.exec(`
    INSERT INTO users (
      id, first_name, last_name, email, password_hash, role,
      is_verified, email_verified, account_status, boarder_status, created_at
    )
    VALUES
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'hash', 'boarder', true, true, 'active', 'confirmed', '2026-01-15 08:00:00+00'),
      (3, 'Lara', 'Landlord', 'landlord@example.com', 'hash', 'landlord', true, true, 'active', NULL, '2026-01-02 08:00:00+00'),
      (4, 'Rival', 'Landlord', 'rival@example.com', 'hash', 'landlord', true, true, 'active', NULL, '2026-01-02 08:00:00+00'),
      (7, 'Other', 'Boarder', 'other@example.com', 'hash', 'boarder', true, true, 'active', 'confirmed', '2026-01-15 08:00:00+00');

    INSERT INTO addresses (id, address_line_1, city, province)
    VALUES (5, '100 Flow Street', 'Manila', 'Metro Manila'),
           (6, '200 Rival Road', 'Cebu', 'Cebu');

    INSERT INTO properties (
      id, landlord_id, address_id, title, price, deposit,
      late_fee_enabled, late_fee_amount, late_fee_grace_days,
      listing_moderation_status, status
    )
    VALUES
      (10, 3, 5, 'Flow House', 6500, 1500, true, 500, 3, 'published', 'available'),
      (11, 4, 6, 'Rival House', 5000, 1000, true, 500, 3, 'published', 'available');

    INSERT INTO rooms (id, property_id, landlord_id, room_number, title, price, deposit, status)
    VALUES
      (100, 10, 3, 'A1', 'Flow Room', 6500, 1500, 'occupied'),
      (102, 10, 3, 'A2', 'Flow Room 2', 6500, 1500, 'occupied'),
      (101, 11, 4, 'B1', 'Rival Room', 5000, 1000, 'occupied');

    INSERT INTO applications (
      id, boarder_id, landlord_id, room_id, message, status, advance_amount,
      next_due_date, created_at, confirmed_at
    )
    VALUES
      (200, 2, 3, 100, 'Me please.', 'confirmed', 6500, '2026-12-20', '2026-01-15 08:00:00+00', '2026-01-15 08:00:00+00'),
      (202, 7, 3, 102, 'Me too.', 'confirmed', 6500, '2026-12-20', '2026-01-15 08:00:00+00', '2026-01-15 08:00:00+00');

    SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT MAX(id) FROM users));
    SELECT setval(pg_get_serial_sequence('addresses', 'id'), (SELECT MAX(id) FROM addresses));
    SELECT setval(pg_get_serial_sequence('properties', 'id'), (SELECT MAX(id) FROM properties));
    SELECT setval(pg_get_serial_sequence('rooms', 'id'), (SELECT MAX(id) FROM rooms));
    SELECT setval(pg_get_serial_sequence('applications', 'id'), (SELECT MAX(id) FROM applications));
  `);

  return {
    pg,
    db,
    env: {
      APP_ENV: 'test',
      APP_ORIGIN: 'http://localhost:4173',
      JWT_SECRET: 'test-secret',
      TEST_DB: db,
    },
    close,
  };
}

async function api(env: Env, path: string, userId: number, init?: RequestInit) {
  return await app.request(
    `http://localhost${path}`,
    {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'X-User-ID': String(userId),
        ...(init?.headers ?? {}),
      },
    },
    env
  );
}

describe('paid amenities under Payments', () => {
  it('supports catalog CRUD, slot limits, boarder requests, approval billing, and rival isolation', async () => {
    const { pg, env, close } = await setup();
    try {
      const createRes = await api(env, '/api/landlord/properties/10/amenities', 3, {
        method: 'POST',
        body: JSON.stringify({
          items: [
            {
              name: 'Parking Slot',
              billing_model: 'monthly',
              price: 600,
              unit_label: 'slot',
              max_slots: 2,
            },
            {
              name: 'Bike Rack',
              billing_model: 'monthly',
              price: 999,
              is_included: true,
            },
          ],
        }),
      });
      expect(createRes.status).toBe(201);
      const createdBody = (await createRes.json()) as {
        data: Array<{ id: number; name: string; price: number; is_included: boolean }>;
      };
      expect(createdBody.data.length).toBe(2);
      const parkingId = createdBody.data.find(a => a.name === 'Parking Slot')!.id;
      const bikeId = createdBody.data.find(a => a.name === 'Bike Rack')!.id;
      expect(createdBody.data.find(a => a.id === bikeId)!.price).toBe(0);

      const rivalRead = await api(env, '/api/landlord/payments/amenities?propertyId=10', 4);
      expect(rivalRead.status).toBe(404);

      const reqRes = await api(env, `/api/boarder/payments/amenities/${parkingId}/request`, 2, {
        method: 'POST',
        body: JSON.stringify({ quantity: 2, notes: '2 motorcycles' }),
      });
      expect(reqRes.status).toBe(201);
      const reqData = (await reqRes.json()) as { data: { id: number; status: string } };
      expect(reqData.data.status).toBe('pending_approval');

      const lNotifRes = await api(env, '/api/notifications', 3);
      expect(lNotifRes.status).toBe(200);
      const lNotifs = ((await lNotifRes.json()) as { data: Array<{ type: string }> }).data;
      expect(lNotifs.some(n => n.type === 'amenity_request')).toBe(true);

      const approveRes = await api(
        env,
        `/api/landlord/payments/amenities/requests/${reqData.data.id}/approve`,
        3,
        { method: 'POST', body: JSON.stringify({}) }
      );
      expect(approveRes.status).toBe(200);
      const approved = (await approveRes.json()) as {
        data: { status: string; next_bill_date: string | null };
      };
      expect(approved.data.status).toBe('active');
      expect(approved.data.next_bill_date).toBeTruthy();

      const charge = (
        await pg.query<{ charge_type: string; amount: number; status: string }>(
          'SELECT charge_type, amount, status FROM payments WHERE tenancy_amenity_id = $1',
          [reqData.data.id]
        )
      ).rows[0];
      expect({ ...charge, amount: Number(charge.amount) }).toEqual({
        charge_type: 'amenity',
        amount: 1200,
        status: 'pending',
      });

      const fullRes = await api(env, `/api/boarder/payments/amenities/${parkingId}/request`, 7, {
        method: 'POST',
        body: JSON.stringify({ quantity: 1 }),
      });
      expect(fullRes.status).toBe(409);

      const assignBike = await api(
        env,
        `/api/landlord/properties/10/amenities/${bikeId}/assign`,
        3,
        {
          method: 'POST',
          body: JSON.stringify({ application_id: 200 }),
        }
      );
      expect(assignBike.status).toBe(201);
      const bikeCharges = Number(
        (
          await pg.query<{ cnt: string }>(
            'SELECT COUNT(*) AS cnt FROM payments WHERE paid_amenity_id = $1',
            [bikeId]
          )
        ).rows[0].cnt
      );
      expect(bikeCharges).toBe(0);
    } finally {
      await close();
    }
  });

  it('logs metered/per-use usage, confirms boarder usage requests, and exempts amenities from late fees', async () => {
    const { pg, db, env, close } = await setup();
    try {
      const createRes = await api(env, '/api/landlord/properties/10/amenities', 3, {
        method: 'POST',
        body: JSON.stringify({
          name: 'AC Sub-meter',
          billing_model: 'per_use',
          price: 18,
          unit_label: 'kWh',
          is_metered: true,
        }),
      });
      const acId = ((await createRes.json()) as { data: Array<{ id: number }> }).data[0].id;

      const logRes = await api(env, `/api/landlord/properties/10/amenities/${acId}/usage`, 3, {
        method: 'POST',
        body: JSON.stringify({
          application_ids: [200],
          previous_reading: 100,
          current_reading: 125,
          due_date: '2026-10-01',
        }),
      });
      expect(logRes.status).toBe(201);
      const logData = (
        (await logRes.json()) as { data: Array<{ total_amount: number; payment_id: number }> }
      ).data[0];
      expect(logData.total_amount).toBe(450);

      const job = await runBillingJob(db, new Date('2026-10-10T02:00:00Z'));
      expect(job.marked_overdue).toBe(1);
      expect(job.late_fees_applied).toBe(0);
      const lateFees = Number(
        (
          await pg.query<{ cnt: string }>(
            "SELECT COUNT(*) AS cnt FROM payments WHERE charge_type = 'late_fee'"
          )
        ).rows[0].cnt
      );
      expect(lateFees).toBe(0);

      const reqUsage = await api(env, `/api/boarder/payments/amenities/${acId}/usage-request`, 2, {
        method: 'POST',
        body: JSON.stringify({ quantity: 10 }),
      });
      expect(reqUsage.status).toBe(201);
      const logId = ((await reqUsage.json()) as { data: { id: number } }).data.id;

      const confirmRes = await api(
        env,
        `/api/landlord/payments/amenities/usage/${logId}/approve`,
        3,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      expect(confirmRes.status).toBe(200);
      expect(
        ((await confirmRes.json()) as { data: { status: string; total_amount: number } }).data
      ).toMatchObject({
        status: 'posted',
        total_amount: 180,
      });
    } finally {
      await close();
    }
  });

  it('renews monthly subscriptions idempotently in runBillingJob and auto-cancels when tenancy ends', async () => {
    const { pg, db, env, close } = await setup();
    try {
      const createRes = await api(env, '/api/landlord/properties/10/amenities', 3, {
        method: 'POST',
        body: JSON.stringify({
          name: 'Mini-Fridge',
          billing_model: 'monthly',
          price: 400,
          unit_label: 'unit',
        }),
      });
      const fridgeId = ((await createRes.json()) as { data: Array<{ id: number }> }).data[0].id;

      const assignRes = await api(
        env,
        `/api/landlord/properties/10/amenities/${fridgeId}/assign`,
        3,
        {
          method: 'POST',
          body: JSON.stringify({ application_id: 200 }),
        }
      );
      const subId = ((await assignRes.json()) as { data: { id: number } }).data.id;

      await pg.query("UPDATE tenancy_amenities SET next_bill_date = '2026-12-20' WHERE id = $1", [
        subId,
      ]);

      const firstRun = await runBillingJob(db, new Date('2026-12-18T02:00:00Z'));
      expect(firstRun.amenities_billed).toBe(1);

      const secondRun = await runBillingJob(db, new Date('2026-12-18T03:00:00Z'));
      expect(secondRun.amenities_billed).toBe(0);

      const subRow = (
        await pg.query<{ next_bill_date: string; status: string }>(
          'SELECT next_bill_date, status FROM tenancy_amenities WHERE id = $1',
          [subId]
        )
      ).rows[0];
      expect(subRow.next_bill_date).toBe('2027-01-20');

      await pg.exec("UPDATE applications SET leave_request_status = 'approved' WHERE id = 200");
      const ended = await endApprovedLeaveNow(db as never, 200, 2);
      expect(ended).toBe(true);

      const afterEnd = (
        await pg.query<{ status: string; cancelled_at: string | null }>(
          'SELECT status, cancelled_at FROM tenancy_amenities WHERE id = $1',
          [subId]
        )
      ).rows[0];
      expect(afterEnd.status).toBe('cancelled');
      expect(afterEnd.cancelled_at).toBeTruthy();
    } finally {
      await close();
    }
  });

  it('deletes only unused catalog items and only for the owner', async () => {
    const { env, close } = await setup();
    try {
      const createRes = await api(env, '/api/landlord/properties/10/amenities', 3, {
        method: 'POST',
        body: JSON.stringify({
          items: [
            { name: 'Unused Locker', billing_model: 'monthly', price: 100 },
            { name: 'Used Parking', billing_model: 'monthly', price: 600 },
          ],
        }),
      });
      const created = ((await createRes.json()) as { data: Array<{ id: number; name: string }> })
        .data;
      const unusedId = created.find(a => a.name === 'Unused Locker')!.id;
      const usedId = created.find(a => a.name === 'Used Parking')!.id;

      await api(env, `/api/boarder/payments/amenities/${usedId}/request`, 2, {
        method: 'POST',
        body: JSON.stringify({ quantity: 1 }),
      });

      const del = (id: number, userId: number) =>
        api(env, `/api/landlord/payments/amenities/${id}`, userId, { method: 'DELETE' });

      expect((await del(unusedId, 4)).status).toBe(404);
      expect((await del(usedId, 3)).status).toBe(409);
      expect((await del(unusedId, 3)).status).toBe(200);
      expect((await del(unusedId, 3)).status).toBe(404);
    } finally {
      await close();
    }
  });
});
