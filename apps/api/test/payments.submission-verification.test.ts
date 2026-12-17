import type { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import app from '../src/index';
import { manilaToday } from '../src/features/payments/repositories/helpers';
import { generateScheduleForApplication } from '../src/features/payments/repositories/schedule';
import { createMemoryR2 } from './memory-r2';
import { setup, chargeRow } from './payments.fixtures';

describe('submission and verification', () => {
  async function firstChargeId(pg: PGlite, db: Database): Promise<number> {
    await generateScheduleForApplication(db, 200);

    const res = await pg.query<{ id: number }>(`SELECT id FROM payments ORDER BY id LIMIT 1`);
    return res.rows[0]?.id ?? 0;
  }

  it('parks a submitted charge in awaiting_verification, then settles it on approval', async () => {
    const { pg, db, env, close } = await setup();
    try {
      const chargeId = await firstChargeId(pg, db);

      const submitted = await app.request(
        `http://localhost/api/boarder/payments/${chargeId}/submissions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
          body: JSON.stringify({ payment_method: 'gcash', reference_number: 'REF-100' }),
        },
        env
      );

      expect(submitted.status).toBe(201);
      expect((await chargeRow(pg, 'deposit'))?.status).toBe('awaiting_verification');

      const duplicate = await app.request(
        `http://localhost/api/boarder/payments/${chargeId}/submissions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
          body: JSON.stringify({ payment_method: 'gcash', reference_number: 'REF-101' }),
        },
        env
      );

      expect(duplicate.status).toBe(409);

      const submissionId = (
        await pg.query<{ id: number }>('SELECT id FROM payment_submissions ORDER BY id LIMIT 1')
      ).rows[0].id;

      const verified = await app.request(
        `http://localhost/api/landlord/submissions/${submissionId}/verify`,
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        env
      );

      expect(verified.status).toBe(200);
      expect((await chargeRow(pg, 'deposit'))?.status).toBe('paid');

      const settled = (
        await pg.query<{
          paid_date: Date | string;
          payment_method: string;
          reference_number: string;
        }>(
          'SELECT paid_date, payment_method, reference_number FROM payments WHERE charge_type = $1',
          ['deposit']
        )
      ).rows[0];

      expect(settled.payment_method).toBe('gcash');
      expect(settled.reference_number).toBe('REF-100');
      const paidDateStr =
        settled.paid_date instanceof Date
          ? settled.paid_date.toISOString().slice(0, 10)
          : String(settled.paid_date).slice(0, 10);
      expect(paidDateStr).toBe(manilaToday());

      const again = await app.request(
        `http://localhost/api/landlord/submissions/${submissionId}/verify`,
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        env
      );

      expect(again.status).toBe(409);
    } finally {
      await close();
    }
  });

  it('auto-creates the next rent charge on verification using submission date', async () => {
    const { pg, db, env, close } = await setup();
    try {
      await generateScheduleForApplication(db, 200);
      const rentId = (await chargeRow(pg, 'rent', '2026-02-15'))!.id;

      const subInsert = await pg.query<{ id: number }>(
        `
          INSERT INTO payment_submissions (
            payment_id, submitted_by, amount, payment_method, reference_number, status, created_at, updated_at
          )
          VALUES ($1, 2, 6500, 'gcash', 'LATE-1', 'pending', '2026-02-20 02:00:00+00', '2026-02-20 02:00:00+00')
          RETURNING id
        `,
        [rentId]
      );

      const verified = await app.request(
        `http://localhost/api/landlord/submissions/${subInsert.rows[0].id}/verify`,
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        env
      );

      expect(verified.status).toBe(200);

      const nextRent = (
        await pg.query<{ due_date: string; notes: string | null; status: string }>(
          `SELECT due_date, notes, status FROM payments WHERE application_id = 200 AND charge_type = 'rent' AND status = 'pending'`
        )
      ).rows[0];

      expect(nextRent.due_date).toBe('2026-03-15');
      expect(nextRent.notes).toContain('late payment');
    } finally {
      await close();
    }
  });

  it('requires a reference number and a valid method', async () => {
    const { pg, db, env, close } = await setup();
    try {
      const chargeId = await firstChargeId(pg, db);

      const noReference = await app.request(
        `http://localhost/api/boarder/payments/${chargeId}/submissions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
          body: JSON.stringify({ payment_method: 'gcash', reference_number: '  ' }),
        },
        env
      );
      const badMethod = await app.request(
        `http://localhost/api/boarder/payments/${chargeId}/submissions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
          body: JSON.stringify({ payment_method: 'crypto', reference_number: 'REF-1' }),
        },
        env
      );

      expect(noReference.status).toBe(400);
      expect(badMethod.status).toBe(400);
    } finally {
      await close();
    }
  });

  it('accepts a cash declaration without a reference, then the landlord approves it', async () => {
    const { pg, db, env, close } = await setup();
    try {
      const chargeId = await firstChargeId(pg, db);

      const submitted = await app.request(
        `http://localhost/api/boarder/payments/${chargeId}/submissions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
          body: JSON.stringify({
            payment_method: 'cash',
            reference_number: '',
            proof_url: 'https://example.com/ignored.png',
          }),
        },
        env
      );

      expect(submitted.status).toBe(201);

      const claim = (
        await pg.query<{
          id: number;
          reference_number: string;
          proof_url: string | null;
          status: string;
        }>('SELECT id, reference_number, proof_url, status FROM payment_submissions')
      ).rows[0];

      expect(claim).toMatchObject({ reference_number: '', proof_url: null, status: 'pending' });

      const verified = await app.request(
        `http://localhost/api/landlord/submissions/${claim.id}/verify`,
        { method: 'POST', headers: { 'X-User-ID': '3' } },
        env
      );

      expect(verified.status).toBe(200);
      expect(
        (await pg.query('SELECT status, payment_method FROM payments WHERE id = $1', [chargeId]))
          .rows[0]
      ).toEqual({ status: 'paid', payment_method: 'cash' });
      expect(
        Number(
          (
            await pg.query<{ n: string }>(
              "SELECT COUNT(*) AS n FROM notifications WHERE user_id = 2 AND type = 'payment_verified'"
            )
          ).rows[0].n
        )
      ).toBe(1);
    } finally {
      await close();
    }
  });

  it('accepts a receipt screenshot by its bytes, even with an empty browser type', async () => {
    const { pg, db, env, close } = await setup();
    try {
      const chargeId = await firstChargeId(pg, db);
      const privateR2 = createMemoryR2();
      const uploadEnv: Env = { ...env, PRIVATE_FILES: privateR2.bucket };
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
      const form = new FormData();
      form.append('proof', new File([png], 'IMG_1234', { type: '' }));

      const uploaded = await app.request(
        `http://localhost/api/boarder/payments/${chargeId}/proof`,
        { method: 'POST', headers: { 'X-User-ID': '2' }, body: form },
        uploadEnv
      );

      expect(uploaded.status).toBe(201);
      expect(privateR2.keys()).toHaveLength(1);
      expect(privateR2.keys()[0]).toMatch(/^payment-proof\//);
      expect(privateR2.contentType(privateR2.keys()[0])).toBe('image/png');

      const notImage = new FormData();
      notImage.append('proof', new File(['hello'], 'receipt.png', { type: 'image/png' }));
      const rejected = await app.request(
        `http://localhost/api/boarder/payments/${chargeId}/proof`,
        { method: 'POST', headers: { 'X-User-ID': '2' }, body: notImage },
        uploadEnv
      );

      expect(rejected.status).toBe(400);
    } finally {
      await close();
    }
  });

  it('returns a rejected claim to the open ledger so it can be resubmitted', async () => {
    const { pg, db, env, close } = await setup();
    try {
      const chargeId = await firstChargeId(pg, db);

      await app.request(
        `http://localhost/api/boarder/payments/${chargeId}/submissions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
          body: JSON.stringify({ payment_method: 'cash', reference_number: 'RECEIPT-9' }),
        },
        env
      );

      const submissionId = (
        await pg.query<{ id: number }>('SELECT id FROM payment_submissions ORDER BY id LIMIT 1')
      ).rows[0].id;

      const missingReason = await app.request(
        `http://localhost/api/landlord/submissions/${submissionId}/reject`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({}),
        },
        env
      );

      expect(missingReason.status).toBe(400);

      const rejected = await app.request(
        `http://localhost/api/landlord/submissions/${submissionId}/reject`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ rejection_reason: 'Wrong reference number' }),
        },
        env
      );

      expect(rejected.status).toBe(200);
      expect((await chargeRow(pg, 'deposit'))?.status).toBe('pending');

      const resubmitted = await app.request(
        `http://localhost/api/boarder/payments/${chargeId}/submissions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
          body: JSON.stringify({ payment_method: 'cash', reference_number: 'RECEIPT-10' }),
        },
        env
      );

      expect(resubmitted.status).toBe(201);
    } finally {
      await close();
    }
  });

  it('lets the landlord record cash in hand and auto-verify it (D29)', async () => {
    const { pg, db, env, close } = await setup();
    try {
      const chargeId = await firstChargeId(pg, db);

      const denied = await app.request(
        `http://localhost/api/landlord/charges/${chargeId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '4' },
          body: JSON.stringify({ payment_method: 'cash', reference_number: 'CASH-1' }),
        },
        env
      );

      expect(denied.status).toBe(404);

      const recorded = await app.request(
        `http://localhost/api/landlord/charges/${chargeId}/record`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '3' },
          body: JSON.stringify({ payment_method: 'cash', reference_number: 'CASH-1' }),
        },
        env
      );

      expect(recorded.status).toBe(201);
      expect((await chargeRow(pg, 'deposit'))?.status).toBe('paid');

      const submission = (
        await pg.query<{ status: string; submitted_by: number; verified_by: number }>(
          'SELECT status, submitted_by, verified_by FROM payment_submissions LIMIT 1'
        )
      ).rows[0];

      expect(submission.status).toBe('verified');
      expect(submission.submitted_by).toBe(3);
      expect(submission.verified_by).toBe(3);
    } finally {
      await close();
    }
  });
});
