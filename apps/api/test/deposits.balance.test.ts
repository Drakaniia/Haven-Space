import { describe, expect, it } from 'vitest';

import {
  DepositError,
  assertEntryFits,
  computeBalances,
  limitViolations,
  normalizeArrangement,
} from '../src/features/deposits/repositories/balance';

const entry = (
  category: string,
  entry_type: string,
  amount_cents: number,
  status = 'recorded'
) => ({
  category,
  entry_type,
  amount_cents,
  status,
});

describe('deposit balances', () => {
  it('keeps original receipts separate from subsequent corrections', () => {
    const [deposit] = computeBalances([
      entry('security_deposit', 'payment', 10000),
      entry('security_deposit', 'adjustment_in', 3000),
      entry('security_deposit', 'adjustment_out', 1000),
    ]);
    expect(deposit).toMatchObject({
      original_cents: 10000,
      adjustment_in_cents: 3000,
      adjustment_out_cents: 1000,
      remaining_cents: 12000,
    });
  });
  it('subtracts deductions, applications and refunds from payments', () => {
    const balances = computeBalances([
      entry('security_deposit', 'payment', 500000),
      entry('security_deposit', 'deduction', 120000),
      entry('security_deposit', 'refund', 100000, 'pending'),
      entry('security_deposit', 'refund', 50000, 'completed'),
      entry('advance_rent', 'payment', 300000),
      entry('advance_rent', 'application', 300000),
    ]);
    const deposit = balances.find(b => b.category === 'security_deposit')!;
    expect(deposit).toMatchObject({
      original_cents: 500000,
      deducted_cents: 120000,
      pending_refund_cents: 100000,
      refunded_cents: 50000,
      remaining_cents: 230000,
      status: 'pending_refund',
    });
    expect(balances.find(b => b.category === 'advance_rent')!.status).toBe('fully_applied');
  });

  it('ignores voided entries', () => {
    const [deposit] = computeBalances([
      entry('security_deposit', 'payment', 100000),
      entry('security_deposit', 'deduction', 100000, 'voided'),
    ]);
    expect(deposit!.remaining_cents).toBe(100000);
  });

  it('rejects entries that overdraw a category or have a bad amount', () => {
    const balances = computeBalances([entry('security_deposit', 'payment', 100000)]);
    expect(() => assertEntryFits(balances, 'security_deposit', 'deduction', 100001)).toThrow(
      DepositError
    );
    expect(() => assertEntryFits(balances, 'security_deposit', 'refund', 0)).toThrow(DepositError);
    expect(() => assertEntryFits(balances, 'security_deposit', 'deduction', 100000)).not.toThrow();
    expect(() => assertEntryFits(balances, 'advance_rent', 'payment', 5)).not.toThrow();
  });
});

describe('policy rules', () => {
  const limits = {
    enforced: true,
    rent_cap_cents: 1000000,
    max_advance_months: 1,
    max_deposit_months: 2,
  };

  it('flags amounts above the RA 9653 months limit', () => {
    const policy = {
      arrangement: 'both' as const,
      security_deposit_cents: 900000,
      advance_rent_cents: 500000,
    };
    expect(limitViolations(policy, limits, 400000)).toHaveLength(2);
    expect(limitViolations(policy, limits, 450000)).toHaveLength(1);
  });

  it('skips the check when disabled or no room is covered', () => {
    const policy = {
      arrangement: 'both' as const,
      security_deposit_cents: 9e6,
      advance_rent_cents: 9e6,
    };
    expect(limitViolations(policy, { ...limits, enforced: false }, 400000)).toEqual([]);
    expect(limitViolations(policy, limits, null)).toEqual([]);
  });

  it('zeroes amounts the arrangement does not use', () => {
    expect(
      normalizeArrangement({
        arrangement: 'security_deposit',
        security_deposit_cents: 5,
        advance_rent_cents: 9,
      })
    ).toEqual({
      arrangement: 'security_deposit',
      security_deposit_cents: 5,
      advance_rent_cents: 0,
    });
  });
});
