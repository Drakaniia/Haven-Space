import { HttpError } from '../../../lib/http';
import {
  DEPOSIT_CATEGORIES,
  type DepositArrangement,
  type DepositCategory,
  type DepositCategoryBalance,
  type DepositEntryStatus,
  type DepositEntryType,
  type DepositLimits,
} from '@haven-space/contracts/deposits';

/**
 * Pure money rules for the deposit ledger (issue #103). Everything is whole centavos.
 * The ledger is append-only: a balance is always recomputed from entries, never stored.
 */

export interface LedgerLike {
  category: string;
  entry_type: string;
  amount_cents: number;
  status: string;
}

export class DepositError extends HttpError {
  constructor(status: number, message: string, code = 'invalid_deposit') {
    super(status, message, { code });
  }
}

const CREDITS: readonly DepositEntryType[] = ['payment', 'adjustment_in'];

export function computeBalances(entries: readonly LedgerLike[]): DepositCategoryBalance[] {
  return DEPOSIT_CATEGORIES.map(category => {
    const balance: DepositCategoryBalance = {
      category,
      original_cents: 0,
      adjustment_in_cents: 0,
      adjustment_out_cents: 0,
      applied_cents: 0,
      deducted_cents: 0,
      refunded_cents: 0,
      pending_refund_cents: 0,
      remaining_cents: 0,
      status: 'none',
    };

    for (const e of entries) {
      if (e.category !== category || (e.status as DepositEntryStatus) === 'voided') continue;
      const type = e.entry_type as DepositEntryType;
      if (type === 'payment') balance.original_cents += e.amount_cents;
      else if (type === 'adjustment_in') balance.adjustment_in_cents += e.amount_cents;
      else if (type === 'application') balance.applied_cents += e.amount_cents;
      else if (type === 'deduction') balance.deducted_cents += e.amount_cents;
      else if (type === 'adjustment_out') balance.adjustment_out_cents += e.amount_cents;
      else if (type === 'refund') {
        if (e.status !== 'completed') balance.pending_refund_cents += e.amount_cents;
        else balance.refunded_cents += e.amount_cents;
      }
    }

    balance.remaining_cents =
      balance.original_cents +
      balance.adjustment_in_cents -
      balance.applied_cents -
      balance.deducted_cents -
      balance.refunded_cents -
      balance.pending_refund_cents -
      balance.adjustment_out_cents;
    const available = balance.remaining_cents > 0;
    if (balance.original_cents || balance.adjustment_in_cents)
      balance.status = category === 'advance_rent' ? 'unused' : 'held';
    if (balance.applied_cents) balance.status = available ? 'partially_applied' : 'fully_applied';
    if (balance.deducted_cents || balance.adjustment_out_cents)
      balance.status = available ? 'partially_deducted' : 'cleared';
    if (balance.refunded_cents)
      balance.status =
        balance.refunded_cents === balance.original_cents + balance.adjustment_in_cents
          ? 'fully_refunded'
          : 'partially_refunded';
    if (balance.pending_refund_cents) balance.status = 'pending_refund';
    if (entries.some(e => e.category === category && e.status === 'disputed'))
      balance.status = 'disputed';
    return balance;
  });
}

/** Rejects an entry that would take its category below zero. */
export function assertEntryFits(
  balances: readonly DepositCategoryBalance[],
  category: DepositCategory,
  entryType: DepositEntryType,
  amountCents: number
): void {
  if (!Number.isInteger(amountCents) || amountCents <= 0 || amountCents > 2147483647) {
    throw new DepositError(400, 'Enter an amount greater than zero');
  }
  if (CREDITS.includes(entryType)) return;
  const remaining = balances.find(b => b.category === category)?.remaining_cents ?? 0;
  if (amountCents > remaining) {
    throw new DepositError(409, 'Amount is more than the remaining balance', 'exceeds_balance');
  }
}

export interface PolicyAmounts {
  arrangement: DepositArrangement;
  security_deposit_cents: number;
  advance_rent_cents: number;
}

/**
 * RA 9653 check against the cheapest covered room, since one policy applies to every room in
 * the property. `minCoveredRentCents` is null when no room is at or below the rent cap.
 */
export function limitViolations(
  policy: PolicyAmounts,
  limits: DepositLimits,
  minCoveredRentCents: number | null
): string[] {
  if (!limits.enforced || minCoveredRentCents === null) return [];
  const problems: string[] = [];
  const maxDeposit = limits.max_deposit_months * minCoveredRentCents;
  const maxAdvance = limits.max_advance_months * minCoveredRentCents;
  if (policy.security_deposit_cents > maxDeposit) {
    problems.push(
      `Security deposit may not exceed ${limits.max_deposit_months} month(s) of rent under RA 9653`
    );
  }
  if (policy.advance_rent_cents > maxAdvance) {
    problems.push(
      `Advance rent may not exceed ${limits.max_advance_months} month(s) of rent under RA 9653`
    );
  }
  return problems;
}

/** Zeroes the amounts a chosen arrangement does not use, so the stored policy is coherent. */
export function normalizeArrangement(policy: PolicyAmounts): PolicyAmounts {
  const keepDeposit = ['security_deposit', 'both', 'other'].includes(policy.arrangement);
  const keepAdvance = ['advance_rent', 'both', 'other'].includes(policy.arrangement);
  return {
    arrangement: policy.arrangement,
    security_deposit_cents: keepDeposit ? policy.security_deposit_cents : 0,
    advance_rent_cents: keepAdvance ? policy.advance_rent_cents : 0,
  };
}
