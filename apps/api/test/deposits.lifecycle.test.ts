import { it, expect } from 'vitest';
import { hash } from 'bcryptjs';
import app from '../src/index';
import { setup } from './payments.fixtures';
import { ensureDepositAccount } from '../src/features/deposits/repositories/accounts';
import { openDepositSettlement } from '../src/features/deposits/repositories/settlement';
import { generateScheduleForApplication } from '../src/features/payments/repositories/schedule';
import { settleCharge } from '../src/features/payments/repositories/submissions';
import { signJwt } from '../src/lib/auth';

async function fixture() {
  const fixture = await setup();
  const request = async (id: number, path: string, body?: unknown, status = 200) => {
    const response = await app.request(
      'http://localhost/api/' + path,
      {
        headers: { 'X-User-ID': String(id), 'Content-Type': 'application/json' },
        method: body ? (path.includes('policies') ? 'PUT' : 'POST') : 'GET',
        body: JSON.stringify(body),
      },
      fixture.env
    );
    const data = (await response.json()) as any;
    expect(response.status, JSON.stringify(data)).toBe(status);
    return data.data ?? data;
  };
  return { ...fixture, request };
}

it('snapshots terms, bills once, ties advance to rent, confirms a refund, then retains history after deletion', async () => {
  const { request, pg, db, close } = await fixture();
  try {
    const policy = 'landlord/deposit-policies/10';
    const amounts = {
      security_deposit_cents: 100000,
      advance_rent_cents: 650000,
      permitted_deductions: ['Damage'],
    };
    for (const arrangement of ['security_deposit', 'advance_rent', 'both']) {
      const saved = await request(3, policy, { arrangement, ...amounts });
      expect(saved.policy.security_deposit_cents).toBe(arrangement === 'advance_rent' ? 0 : 100000);
      expect(saved.policy.advance_rent_cents).toBe(arrangement === 'security_deposit' ? 0 : 650000);
    }
    await ensureDepositAccount(db, 200);
    await request(3, policy, { arrangement: 'none' });
    await generateScheduleForApplication(db, 200, { horizonMonths: 1 });
    const bills = (
      await pg.query<{ id: number; charge_type: string; amount: number }>('SELECT * FROM payments')
    ).rows;
    const bill = (kind: string) => bills.find(b => b.charge_type === kind)!;
    expect(bill('deposit').amount).toBe(1000);
    expect(bill('advance').amount).toBe(6500);
    for (const type of ['deposit', 'advance']) {
      await settleCharge(db, bill(type).id, {
        paymentMethod: 'cash',
        reference: 'r',
        paidDate: '2026-01-15',
        actorId: 3,
      });
    }
    const account = (await request(2, 'boarder/deposits/1')).account;
    expect(account.entries).toHaveLength(2);
    const source = (category: string) =>
      account.entries.find((e: { category: string }) => e.category === category).id;
    const post = 'landlord/deposits/1/entries';
    const advance = {
      category: 'advance_rent',
      entry_type: 'application',
      entry_date: '2026-01-15',
      description: 'January',
      amount_cents: 650000,
      source_entry_id: source('advance_rent'),
      period_start: '2026-01-15',
      period_end: '2026-02-15',
      related_payment_id: bill('rent').id,
      idempotency_key: 'a',
    };
    await request(3, post, { ...advance, period_end: '2026-03-15' }, 400);
    await request(3, post, advance, 201);
    const deduction = {
      category: 'security_deposit',
      entry_type: 'deduction',
      entry_date: '2026-01-16',
      description: 'Damage to door',
      amount_cents: 25000,
      source_entry_id: source('security_deposit'),
      evidence_url: 'https://example.org/photo',
      idempotency_key: 'd',
    };
    await request(4, post, deduction, 404);
    await request(3, post, deduction, 201);
    const detail = (await request(2, 'boarder/deposits/1')).account;
    expect(detail.balances[0].remaining_cents).toBe(75000);
    expect(detail.entries[0].description).toBe('Damage to door');
    await pg.exec("UPDATE applications SET status='ended' WHERE id=200");
    await openDepositSettlement(db, 200);
    const refund = {
      ...deduction,
      entry_type: 'refund',
      description: 'Returned by cash',
      amount_cents: 75000,
      refund_method: 'cash',
      idempotency_key: 'r',
    };
    const { id } = await request(3, post, refund, 201);
    await request(3, post, refund);
    await request(3, post, { ...refund, idempotency_key: 'r2' }, 409);
    await pg.exec("UPDATE deposit_ledger_entries SET dispute_deadline_at=now()-interval '9 days'");
    expect((await request(2, 'boarder/deposits/1')).account.balances[0].refunded_cents).toBe(0);
    expect((await request(2, 'users/deletion')).unresolved_cents).toBe(75000);
    await request(3, 'landlord/deposits/1/settlement', { notes: 'closed' }, 409);
    const confirm = 'boarder/deposits/entries/' + id + '/confirm';
    await request(7, confirm, {}, 409);
    await request(2, confirm, {});
    await request(2, confirm, {}, 409);
    await request(3, 'landlord/deposits/1/settlement', { notes: 'closed' });
    expect((await request(2, 'users/deletion')).eligible).toBe(false);
    await request(2, 'boarder/deposits/1/review', { confirm: true });
    expect((await request(2, 'users/deletion')).eligible).toBe(true);
    await pg.query('UPDATE users SET password_hash=$1 WHERE id=2', [
      await hash('test password', 4),
    ]);
    await request(2, 'users/deletion', { confirm: true, password: 'incorrect' }, 403);
    await request(2, 'users/deletion', { confirm: true, password: 'test password' });
    await request(2, 'users/deletion', undefined, 401);
    expect((await request(5, 'admin/deposits/1')).account.entries).toHaveLength(5);
    expect((await request(3, 'landlord/deposits/1')).account.boarder_name).toBe('Deleted Account');
    expect((await request(7, 'users/deletion')).eligible).toBe(false);
  } finally {
    await close();
  }
});

it('blocks active boarders, shared managers, owners, unpaid utilities and contested refunds', async () => {
  const { db, pg, request, close } = await fixture();
  try {
    const check = (id: number) => request(id, 'users/deletion');
    expect((await check(3)).eligible).toBe(false);
    await pg.exec("UPDATE properties SET listing_moderation_status='draft' WHERE id=10");
    expect((await check(3)).eligible).toBe(false);
    await pg.exec('INSERT INTO property_access(property_id,landlord_id,granted_by) VALUES(10,4,3)');
    expect((await check(4)).checks.find((c: { key: string }) => c.key === 'managed').passed).toBe(
      false
    );
    await ensureDepositAccount(db, 200);
    const entry = {
      category: 'security_deposit',
      entry_type: 'payment',
      entry_date: '2026-01-15',
      description: 'Cash',
      amount_cents: 20000,
      idempotency_key: 'a',
    };
    const { id } = await request(3, 'landlord/deposits/1/entries', entry, 201);
    await pg.exec(
      "UPDATE applications SET status='ended' WHERE id=200; INSERT INTO payments(boarder_id,landlord_id,property_id,room_id,application_id,charge_type,amount,due_date) VALUES (2,3,10,100,200,'utility',500,'2026-02-15')"
    );
    await openDepositSettlement(db, 200);
    expect((await request(2, 'boarder/deposits/1')).account.settlement.unpaid_utilities_cents).toBe(
      50000
    );
    expect((await check(2)).eligible).toBe(false);
    const refund = await request(
      3,
      'landlord/deposits/1/entries',
      {
        ...entry,
        source_entry_id: id,
        entry_type: 'refund',
        refund_method: 'cash',
        idempotency_key: 'b',
      },
      201
    );
    await request(2, 'boarder/deposits/entries/' + refund.id + '/dispute', {
      reason: 'Not received',
    });
    expect((await check(2)).clearance_status).toBe('disputed');
    expect((await check(2)).unresolved_cents).toBe(20000);
  } finally {
    await close();
  }
});

it('binds Google deletion verification to the account and rechecks eligibility at submission', async () => {
  const { pg, request, close } = await fixture();
  try {
    await pg.exec("UPDATE users SET google_id='abc',password_hash='' WHERE id=7");
    const proof = await signJwt(
      { type: 'delete_account', account: 7, google: 'abc' },
      'test-secret',
      300
    );
    await request(7, 'users/deletion', { confirm: true, proof }, 409);
    await pg.exec("UPDATE applications SET status='ended' WHERE id=201");
    await request(
      7,
      'users/deletion',
      {
        confirm: true,
        proof: await signJwt(
          { type: 'delete_account', account: 2, google: 'abc' },
          'test-secret',
          300
        ),
      },
      403
    );
    await request(7, 'users/deletion', { confirm: true, proof });
  } finally {
    await close();
  }
});

it('reconciles a historical payment once without assigning a later agreement', async () => {
  const { pg, request, close } = await fixture();
  try {
    await pg.exec(
      "UPDATE applications SET status='ended' WHERE id=200; INSERT INTO payments(id,boarder_id,landlord_id,property_id,room_id,application_id,charge_type,amount,due_date,paid_date,status) VALUES(123,2,3,10,100,200,'advance',1000,'2026-01-15','2026-01-15','paid')"
    );
    await request(3, 'landlord/deposit-policies/10', { arrangement: 'none' });
    expect((await request(2, 'boarder/deposits')).unlinked).toHaveLength(1);
    const path = 'landlord/deposits/reconcile/123';
    await request(4, path, {}, 409);
    await request(3, path, {}, 400);
    await request(3, path, { period_start: '2026-01-15', period_end: '2026-02-15' });
    await request(3, path, {}, 409);
    const list = await request(2, 'boarder/deposits');
    expect(list.unlinked).toHaveLength(0);
    expect(list.accounts[0].clearance_status).toBe('pending_settlement');
    expect(list.accounts[0].balances[1].remaining_cents).toBe(100000);
  } finally {
    await close();
  }
});
