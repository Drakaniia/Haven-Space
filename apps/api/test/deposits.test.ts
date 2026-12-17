import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { ensureDepositAccount } from '../src/features/deposits/repositories/accounts';
import { openDepositSettlement } from '../src/features/deposits/repositories/settlement';
import { setup } from './payments.fixtures';

const json = (userId: number, method: string, body?: unknown) => ({
  method,
  headers: { 'Content-Type': 'application/json', 'X-User-ID': String(userId) },
  body: body === undefined ? undefined : JSON.stringify(body),
});

describe('deposit policy, ledger and settlement', () => {
  it('enforces RA 9653 limits, scopes by property, and keeps the ledger append-only', async () => {
    const { db, env, close } = await setup();
    try {
      const req = (path: string, init: RequestInit) => app.request(`http://localhost${path}`, init, env);

      // Policy over the 2-month deposit limit is refused (rent 6500 -> max 13000 pesos).
      const tooHigh = await req(
        '/api/landlord/deposit-policies/10',
        json(3, 'PUT', { arrangement: 'both', security_deposit_cents: 2_000_000, advance_rent_cents: 650_000 })
      );
      expect(tooHigh.status).toBe(422);

      const saved = await req(
        '/api/landlord/deposit-policies/10',
        json(3, 'PUT', { arrangement: 'both', security_deposit_cents: 1_300_000, advance_rent_cents: 650_000 })
      );
      expect(saved.status).toBe(200);

      // Rival landlord cannot touch property 10.
      expect((await req('/api/landlord/deposit-policies/10', json(4, 'GET'))).status).toBe(404);

      // Account is created on confirmation (called directly: the fixture inserts rows already confirmed).
      await ensureDepositAccount(db, 200);
      const listed = (await (await req('/api/landlord/deposits', json(3, 'GET'))).json()) as {
        data: { accounts: Array<{ id: number }> };
      };
      expect(listed.data.accounts).toHaveLength(1);
      const accountId = listed.data.accounts[0]!.id;
      expect((await req(`/api/landlord/deposits/${accountId}`, json(4, 'GET'))).status).toBe(404);

      const entry = {
        category: 'security_deposit',
        entry_type: 'payment',
        amount_cents: 1_300_000,
        entry_date: '2026-01-15',
        idempotency_key: 'pay-1',
        description: 'Cash received at move-in',
      };
      const first = await req(`/api/landlord/deposits/${accountId}/entries`, json(3, 'POST', entry));
      expect(first.status, await first.clone().text()).toBe(201);
      // Same key again is a no-op, not a second credit.
      const replay = await req(`/api/landlord/deposits/${accountId}/entries`, json(3, 'POST', entry));
      expect(replay.status).toBe(200);

      // Deduction larger than the balance is refused.
      const overdraw = await req(
        `/api/landlord/deposits/${accountId}/entries`,
        json(3, 'POST', { ...entry, entry_type: 'deduction', amount_cents: 1_300_001, idempotency_key: 'd-1', description: 'Damage' })
      );
      expect(overdraw.status).toBeGreaterThanOrEqual(400);

      const detail = (await (await req(`/api/boarder/deposits/${accountId}`, json(2, 'GET'))).json()) as {
        data: { account: { balances: Array<{ category: string; remaining_cents: number }> } };
      };
      expect(
        detail.data.account.balances.find(b => b.category === 'security_deposit')!.remaining_cents
      ).toBe(1_300_000);
      // Another boarder cannot read it.
      expect((await req(`/api/boarder/deposits/${accountId}`, json(7, 'GET'))).status).toBe(404);

      // Checkout opens a pending settlement for the held balance.
      await openDepositSettlement(db, 200);
      const pending = (await (await req(`/api/landlord/deposits/${accountId}`, json(3, 'GET'))).json()) as {
        data: { account: { clearance_status: string } };
      };
      expect(pending.data.account.clearance_status).toBe('pending_settlement');
    } finally {
      await close();
    }
  });
});
