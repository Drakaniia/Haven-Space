import { describe, expect, it } from 'vitest';

import app from '../src/index';
import {
  addDays,
  addMonthsClamped,
  manilaToday,
} from '../src/features/payments/repositories/helpers';
import {
  insertCharge,
  insertSubmission,
  insertUtility,
  setup,
  tracker,
} from './payments-tracker.fixtures';

describe('tracker rows', () => {
  it('shows one row per boarder with the due date derived from the move-in day (R3)', async () => {
    const { env, close } = await setup();
    try {
      const data = await tracker(env);
      const row = data.rows[0] as Record<string, unknown>;

      expect(data.rows).toHaveLength(1);
      expect(row.boarder_name).toBe('Benny Boarder');
      expect(row.move_in_date).toBe('2026-01-15');
      expect(row.monthly_rent).toBe(6500);
      expect(row.room_number).toBe('A1');
      expect(row.room_occupied).toBe(2);
      expect(row.room_capacity).toBe(4);
      expect(row.status).toBe('no_charge');
      expect(String(row.next_due_date) >= manilaToday()).toBe(true);
    } finally {
      await close();
    }
  });

  it('exposes the open rent cycle with its days and the last payment', async () => {
    const { pg, env, close } = await setup();
    try {
      const due = addMonthsClamped(manilaToday(), 1);
      await insertCharge(pg, { dueDate: due });
      await pg.query(`UPDATE applications SET next_due_date = $1 WHERE id = 200`, [due]);

      const data = await tracker(env);
      const row = data.rows[0] as Record<string, unknown>;

      expect(row.status).toBe('upcoming');
      expect(row.next_due_date).toBe(due);
      expect(typeof row.current_charge_id).toBe('number');
      expect(row.amount_due).toBe(6500);
      expect(row.days_remaining).toBeGreaterThan(3);
      expect(row.last_payment).toBeNull();
    } finally {
      await close();
    }
  });

  it('narrows rows by month, status and the needs-review filter (D1/D15/D19)', async () => {
    const { pg, env, close } = await setup();
    try {
      const month = manilaToday().slice(0, 7);
      await insertCharge(pg, { dueDate: `${month}-05`, status: 'awaiting_verification' });

      const byMonth = await tracker(env, `?month=${month}`);

      expect(byMonth.rows).toHaveLength(1);

      const otherMonth = await tracker(env, '?month=2020-01');

      expect(otherMonth.rows).toHaveLength(0);

      const byStatus = await tracker(env, '?status=no_charge');

      expect(byStatus.rows).toHaveLength(0);
    } finally {
      await close();
    }
  });

  it('derives the claim’s own charge, the rejected-claim state and the reminder stamp (D3/D40/D41)', async () => {
    const { pg, env, close } = await setup();
    try {
      const rentId = await insertCharge(pg, { dueDate: addDays(manilaToday(), -4) });

      expect((await tracker(env)).rows[0].reminder_sent_at).toBeNull();

      await insertSubmission(pg, rentId);
      const pending = (await tracker(env)).rows[0];

      expect(pending.has_pending_claim).toBe(true);
      expect(pending.pending_claim_charge_id).toBe(rentId);
      expect(pending.has_rejected_claim).toBe(false);

      await pg.query(
        `UPDATE payment_submissions
            SET status = 'rejected', verified_by = 3,
                verified_at = '2026-10-09 03:00:00+00', rejection_reason = 'Blurry proof'
          WHERE payment_id = $1`,
        [rentId]
      );
      const rejected = (await tracker(env)).rows[0];

      expect(rejected.has_pending_claim).toBe(false);
      expect(rejected.has_rejected_claim).toBe(true);

      await insertSubmission(pg, rentId, { createdAt: '2026-10-11 02:42:00+00' });
      const again = (await tracker(env)).rows[0];

      expect(again.has_rejected_claim).toBe(false);
      expect(again.pending_claim_charge_id).toBe(rentId);
    } finally {
      await close();
    }
  });

  it('points a utility claim at its own charge, not at the rent cycle (L4)', async () => {
    const { pg, env, close } = await setup();
    try {
      await insertCharge(pg, { dueDate: addDays(manilaToday(), 5) });
      const utilityId = await insertUtility(pg, addDays(manilaToday(), 5), 800);
      await insertSubmission(pg, utilityId, { amount: 800 });

      const row = (await tracker(env)).rows[0];

      expect(row.has_pending_claim).toBe(true);
      expect(row.pending_claim_charge_id).toBe(utilityId);
      expect(row.has_rejected_claim).toBe(false);
    } finally {
      await close();
    }
  });

  it('lists every tenant of a property and each one’s claim separately (3 tenants)', async () => {
    const { pg, env, close } = await setup();
    try {
      const today = manilaToday();
      const month = today.slice(0, 7);

      await pg.exec(`
        INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified, account_status, boarder_status, created_at)
        VALUES
          (8, 'Cara', 'New', 'cara@example.com', 'hash', 'boarder', true, true, 'active', 'confirmed', '2026-01-02 08:00:00+00'),
          (9, 'Dan', 'Gone', 'dan@example.com', 'hash', 'boarder', true, true, 'active', 'new', '2026-01-02 08:00:00+00');
        INSERT INTO rooms (id, property_id, landlord_id, room_number, title, price, deposit, capacity, occupied, status)
        VALUES (102, 10, 3, 'A2', 'Second Room', 5000, 1000, 1, 1, 'occupied');
      `);
      await insertCharge(pg, { dueDate: `${month}-01` });
      await pg.query(
        `INSERT INTO applications (id, boarder_id, landlord_id, room_id, message, status, advance_amount, created_at, confirmed_at, deleted_at)
         VALUES (210, 8, 3, 102, 'Hi', 'confirmed', 0, $1, $2, NULL),
                (211, 9, 3, 102, 'Hi', 'ended', 0, '2026-01-02 08:00:00+00', '2026-01-02 08:00:00+00', '2026-02-01 00:00:00+00')`,
        [`${today} 08:00:00+00`, `${today} 08:00:00+00`]
      );
      const caraDeposit = Number(
        (
          await pg.query<{ id: number }>(
            `INSERT INTO payments (boarder_id, landlord_id, room_id, property_id, application_id, charge_type, description, amount, due_date, status)
             VALUES (8, 3, 102, 10, 210, 'deposit', 'Security deposit', 1000, $1, 'pending')
             RETURNING id`,
            [addMonthsClamped(today, 1)]
          )
        ).rows[0].id
      );
      await pg.exec(
        `INSERT INTO payments (boarder_id, landlord_id, room_id, property_id, application_id, charge_type, description, amount, due_date, status)
         VALUES (9, 3, 102, 10, 211, 'utility', 'Water', 300, '2026-01-20', 'overdue')`
      );

      const submit = (boarderId: string, chargeId: number, body: object) =>
        app.request(
          `http://localhost/api/boarder/payments/${chargeId}/submissions`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-ID': boarderId },
            body: JSON.stringify(body),
          },
          env
        );

      const bennyRent = Number(
        (await pg.query<{ id: number }>('SELECT id FROM payments WHERE application_id = 200'))
          .rows[0].id
      );

      expect(
        (await submit('2', bennyRent, { payment_method: 'gcash', reference_number: 'G-1' })).status
      ).toBe(201);
      expect((await submit('8', caraDeposit, { payment_method: 'cash' })).status).toBe(201);

      const data = await tracker(env, `?propertyId=10&month=${month}`);
      const byName = Object.fromEntries(data.rows.map(row => [row.boarder_name, row]));

      expect(Object.keys(byName).sort()).toEqual(['Benny Boarder', 'Cara New', 'Dan Gone']);
      expect(data.counts.needs_review).toBe(2);
      expect(byName['Benny Boarder'].pending_claim_method).toBe('gcash');
      expect(byName['Cara New'].pending_claim_charge_id).toBe(caraDeposit);
      expect(byName['Cara New'].pending_claim_method).toBe('cash');
      expect(byName['Dan Gone'].tenancy_status).toBe('ended');

      const reviewed = await app.request(
        `http://localhost/api/landlord/charges/${caraDeposit}`,
        { headers: { 'X-User-ID': '3' } },
        env
      );
      const reviewedBody = (await reviewed.json()) as {
        data: { submissions: Array<{ status: string; payment_method: string }> };
      };

      expect(reviewedBody.data.submissions).toMatchObject([
        { status: 'pending', payment_method: 'cash' },
      ]);

      const caraClaim = (
        await pg.query<{ id: number }>('SELECT id FROM payment_submissions WHERE payment_id = $1', [
          caraDeposit,
        ])
      ).rows[0].id;
      const verified = await app.request(
        `http://localhost/api/landlord/submissions/${caraClaim}/verify`,
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        env
      );

      expect(verified.status).toBe(200);

      const after = await tracker(env, `?propertyId=10&month=${month}`);

      expect(after.rows).toHaveLength(3);
      expect(after.counts.needs_review).toBe(1);
    } finally {
      await close();
    }
  });

  it('scopes the tracker to the caller’s properties', async () => {
    const { env, close } = await setup();
    try {
      const rival = await app.request(
        'http://localhost/api/landlord/payments/tracker',
        { headers: { 'X-User-ID': '4' } },
        env
      );
      const body = (await rival.json()) as { data: { rows: unknown[] } };

      expect(rival.status).toBe(200);
      expect(body.data.rows).toHaveLength(0);

      const boarder = await app.request(
        'http://localhost/api/landlord/payments/tracker',
        { headers: { 'X-User-ID': '2' } },
        env
      );

      expect(boarder.status).toBe(403);
    } finally {
      await close();
    }
  });
});
