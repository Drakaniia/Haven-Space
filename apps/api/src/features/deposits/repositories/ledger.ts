import { sql } from 'drizzle-orm';

import type {
  DepositCategory,
  DepositEntryInput,
  DepositEntryType,
} from '@haven-space/contracts/deposits';

import type { Database } from '../../../db';
import { DepositError, assertEntryFits, computeBalances, type LedgerLike } from './balance';

/** 7-day window for the boarder to dispute a deduction or pending refund (decision on #103). */
export const DISPUTE_WINDOW_DAYS = 7;

const MANUAL_TYPES: readonly DepositEntryType[] = [
  'payment',
  'application',
  'deduction',
  'refund',
  'adjustment_in',
  'adjustment_out',
];

export interface LedgerActor {
  userId: number;
  name: string;
}

export interface NewEntry extends Omit<DepositEntryInput, 'entry_type'> {
  entry_type: DepositEntryType;
}

/**
 * Appends one entry under a row lock on the account, so two concurrent writes can never
 * overdraw a balance. A repeated `idempotency_key` returns the original entry id.
 */
export async function appendLedgerEntry(
  db: Database,
  accountId: number,
  input: NewEntry,
  actor: LedgerActor
): Promise<{ id: number; duplicate: boolean }> {
  if (!MANUAL_TYPES.includes(input.entry_type)) throw new DepositError(400, 'Invalid entry type');
  if (!input.idempotency_key) throw new DepositError(400, 'Missing idempotency key');
  if (!input.description.trim()) throw new DepositError(400, 'Enter a reason for this entry');
  if (input.entry_type === 'deduction' && !input.evidence_url && !input.description.trim()) {
    throw new DepositError(400, 'A deduction needs a reason');
  }

  return await db.transaction(async tx => {
    const locked = await tx.execute(
      sql`SELECT clearance_status FROM deposit_accounts WHERE id = ${accountId} FOR UPDATE`
    );
    const account = locked.rows[0] as { clearance_status: string } | undefined;
    if (!account) throw new DepositError(404, 'Deposit account not found', 'not_found');

    const existing = await tx.execute(sql`
      SELECT id FROM deposit_ledger_entries
      WHERE account_id = ${accountId} AND idempotency_key = ${input.idempotency_key}
    `);
    if (existing.rows[0]) return { id: Number((existing.rows[0] as { id: number }).id), duplicate: true };

    if (account.clearance_status === 'settled') {
      throw new DepositError(409, 'This account is settled and its ledger is closed', 'settled');
    }

    const entries = (
      await tx.execute(sql`
        SELECT category, entry_type, amount_cents, status
        FROM deposit_ledger_entries WHERE account_id = ${accountId}
      `)
    ).rows as unknown as LedgerLike[];
    assertEntryFits(computeBalances(entries), input.category, input.entry_type, input.amount_cents);

    if (input.source_entry_id) {
      const src = await tx.execute(sql`
        SELECT 1 FROM deposit_ledger_entries
        WHERE id = ${input.source_entry_id} AND account_id = ${accountId}
      `);
      if (!src.rows[0]) throw new DepositError(400, 'Source entry is not in this account');
    }

    const isRefund = input.entry_type === 'refund';
    const status = isRefund ? 'pending' : 'recorded';
    const deadline = isRefund || input.entry_type === 'deduction'
      ? sql`now() + (${DISPUTE_WINDOW_DAYS} || ' days')::interval`
      : sql`NULL`;

    const inserted = await tx.execute(sql`
      INSERT INTO deposit_ledger_entries
        (account_id, category, entry_type, amount_cents, source_entry_id, status, entry_date,
         description, related_payment_id, period_start, period_end, evidence_url, refund_method,
         idempotency_key, performed_by, performed_by_name, dispute_deadline_at)
      VALUES
        (${accountId}, ${input.category}, ${input.entry_type}, ${input.amount_cents},
         ${input.source_entry_id ?? null}, ${status}, ${input.entry_date}, ${input.description.trim()},
         ${input.related_payment_id ?? null}, ${input.period_start ?? null}, ${input.period_end ?? null},
         ${input.evidence_url ?? null}, ${input.refund_method ?? null}, ${input.idempotency_key},
         ${actor.userId}, ${actor.name}, ${deadline})
      RETURNING id
    `);
    return { id: Number((inserted.rows[0] as { id: number }).id), duplicate: false };
  });
}

/** Boarder objects to a deduction or pending refund inside the window. */
export async function disputeEntry(
  db: Database,
  entryId: number,
  boarderId: number,
  reason: string
): Promise<void> {
  if (!reason.trim()) throw new DepositError(400, 'Explain why you are disputing this entry');
  const result = await db.execute(sql`
    UPDATE deposit_ledger_entries e
    SET status = 'disputed', disputed_at = now(), dispute_reason = ${reason.trim()}
    FROM deposit_accounts da
    WHERE e.id = ${entryId} AND da.id = e.account_id AND da.boarder_id = ${boarderId}
      AND e.entry_type IN ('deduction', 'refund') AND e.status IN ('recorded', 'pending')
      AND e.dispute_deadline_at > now()
    RETURNING e.account_id
  `);
  const row = result.rows[0] as { account_id: number } | undefined;
  if (!row) {
    throw new DepositError(409, 'This entry can no longer be disputed', 'dispute_closed');
  }
  await db.execute(sql`
    UPDATE deposit_accounts SET clearance_status = 'disputed', updated_at = now()
    WHERE id = ${Number(row.account_id)}
  `);
}

export function entryCategory(value: unknown): DepositCategory | null {
  return value === 'security_deposit' || value === 'advance_rent' || value === 'other_refundable'
    ? value
    : null;
}
