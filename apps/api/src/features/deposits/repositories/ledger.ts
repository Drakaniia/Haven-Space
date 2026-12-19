import { sql } from 'drizzle-orm';

import type {
  DepositCategory,
  DepositEntryInput,
  DepositEntryType,
} from '@haven-space/contracts/deposits';

import { ensureDepositAccount, unlinkedPayments } from './accounts';
import { openDepositSettlement } from './settlement';
import { getDepositLimits } from './policy';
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
  if (
    input.idempotency_key.startsWith('bill-') &&
    (!input.related_payment_id || input.entry_type !== 'payment')
  )
    throw new DepositError(400, 'Invalid transaction reference');
  if (!input.idempotency_key || input.idempotency_key.length > 128)
    throw new DepositError(400, 'Missing idempotency key');
  if (!input.description.trim()) throw new DepositError(400, 'Enter a reason for this entry');

  return await db.transaction(async tx => {
    const locked = await tx.execute(
      sql`SELECT da.*, r.price FROM deposit_accounts da JOIN rooms r ON r.id=da.room_id
        WHERE da.id = ${accountId} FOR UPDATE OF da`
    );
    const account = locked.rows[0] as
      | {
          clearance_status: string;
          boarder_id: number;
          application_id: number;
          policy_snapshot: Record<string, unknown>;
          price: number;
        }
      | undefined;
    if (!account) throw new DepositError(404, 'Deposit account not found', 'not_found');

    const existing = await tx.execute(sql`
      SELECT id FROM deposit_ledger_entries
      WHERE account_id = ${accountId} AND idempotency_key = ${input.idempotency_key}
    `);
    if (existing.rows[0])
      return { id: Number((existing.rows[0] as { id: number }).id), duplicate: true };

    if (!['not_required', 'pending_settlement'].includes(account.clearance_status)) {
      throw new DepositError(409, 'This account is settled and its ledger is closed', 'settled');
    }

    const entries = (
      await tx.execute(sql`
        SELECT category, entry_type, amount_cents, status
        FROM deposit_ledger_entries WHERE account_id = ${accountId}
      `)
    ).rows as unknown as LedgerLike[];
    assertEntryFits(computeBalances(entries), input.category, input.entry_type, input.amount_cents);

    const policy = account.policy_snapshot;
    const credit = ['payment', 'adjustment_in'].includes(input.entry_type);
    const advance = input.category === 'advance_rent';
    const security = input.category === 'security_deposit';
    const validDate = (v?: string | null) =>
      !!v &&
      /^\d{4}-\d{2}-\d{2}$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v;
    if (!validDate(input.entry_date)) throw new DepositError(400, 'Invalid transaction date');
    if (input.evidence_url && !/^https:\/\//i.test(input.evidence_url))
      throw new DepositError(400, 'Use an HTTPS evidence link');
    if (input.entry_type === 'refund' && !input.refund_method)
      throw new DepositError(400, 'Provide a refund method');
    if (
      advance &&
      (credit || input.entry_type === 'application') &&
      (!validDate(input.period_start) ||
        !validDate(input.period_end) ||
        input.period_start! >= input.period_end!)
    )
      throw new DepositError(400, 'Specify the agreed advance rental period');
    if (credit && (security || advance)) {
      if (
        !input.related_payment_id &&
        (
          await tx.execute(sql`SELECT 1 FROM payments WHERE application_id=${account.application_id}
        AND charge_type=${
          advance ? 'advance' : 'deposit'
        } AND status IN ('pending','overdue','awaiting_verification') LIMIT 1`)
        ).rows.length
      )
        throw new DepositError(409, 'Record the existing charge under Payments first');
      const limits = await getDepositLimits(tx as unknown as Database);
      const rent = Number(policy.rent_cents ?? Math.round(Number(account.price) * 100));
      const balance = computeBalances(entries).find(b => b.category === input.category)!;
      const total = balance.original_cents + balance.adjustment_in_cents + input.amount_cents;
      const agreed = policy[advance ? 'advance_rent_cents' : 'security_deposit_cents'];
      if (
        (typeof agreed === 'number' && total > agreed) ||
        (limits.enforced &&
          rent <= limits.rent_cap_cents &&
          total > rent * (advance ? limits.max_advance_months : limits.max_deposit_months))
      )
        throw new DepositError(422, 'Payment exceeds the agreed or statutory limit');
    }
    if (input.entry_type === 'deduction' || input.entry_type === 'adjustment_out') {
      if (
        advance ||
        !input.evidence_url ||
        !Array.isArray(policy.permitted_deductions) ||
        !policy.permitted_deductions.some(
          reason => typeof reason === 'string' && input.description.startsWith(reason)
        )
      )
        throw new DepositError(400, 'Use a permitted deduction reason and attach evidence');
    }
    if (credit && input.source_entry_id)
      throw new DepositError(400, 'Credits cannot consume a payment');
    if (!credit) {
      const source = (
        await tx.execute(sql`SELECT e.period_start,e.period_end,e.amount_cents -
        COALESCE((SELECT SUM(amount_cents) FROM deposit_ledger_entries WHERE source_entry_id=e.id AND status<>'voided'),0) AS available
        FROM deposit_ledger_entries e WHERE e.id=${
          input.source_entry_id ?? null
        } AND e.account_id=${accountId}
        AND e.category=${
          input.category
        } AND e.entry_type IN ('payment','adjustment_in') AND e.status='recorded'`)
      ).rows[0];
      if (!source || Number(source.available) < input.amount_cents)
        throw new DepositError(409, 'Select a payment with enough remaining funds');
      if (
        advance &&
        input.entry_type === 'application' &&
        (source.period_start !== input.period_start || source.period_end !== input.period_end)
      )
        throw new DepositError(400, 'Advance must match the original rental period');
    }
    if (input.entry_type === 'application') {
      if (!advance && (policy.allow_deposit_application !== true || !input.evidence_url))
        throw new DepositError(400, 'Documented application authority is required');
      const paid = await tx.execute(sql`UPDATE payments SET status='paid',paid_date=${
        input.entry_date
      }::date,
        payment_method=${input.category}, updated_at=now() WHERE id=${
        input.related_payment_id ?? null
      }
        AND application_id=${account.application_id} AND status IN ('pending','overdue')
        AND charge_type NOT IN ('deposit','advance') AND round((amount+COALESCE(late_fee,0))*100)=${
          input.amount_cents
        }
        AND (${!advance} OR (charge_type='rent' AND period_start=${
        input.period_start ?? null
      } AND period_end=${input.period_end ?? null}))
        RETURNING id`);
      if (!paid.rows.length)
        throw new DepositError(409, 'Choose a matching unpaid bill and its full amount');
    } else if (input.related_payment_id) {
      const bill = await tx.execute(sql`SELECT id FROM payments WHERE id=${input.related_payment_id}
        AND application_id=${account.application_id} AND status='paid' AND charge_type=${
        advance ? 'advance' : 'deposit'
      }
        AND round(amount*100)=${
          input.amount_cents
        } AND deposit_resolution IS NULL AND (period_start IS NULL OR period_start=${
        input.period_start ?? null
      }) AND (period_end IS NULL OR period_end=${input.period_end ?? null})`);
      if (
        input.entry_type !== 'payment' ||
        (!security && !advance) ||
        !bill.rows.length ||
        input.idempotency_key !== 'bill-' + input.related_payment_id
      )
        throw new DepositError(400, 'Invalid payment reference');
    }
    const isRefund = input.entry_type === 'refund';
    const status = isRefund ? 'pending' : 'recorded';
    const deadline =
      isRefund || input.entry_type === 'deduction'
        ? sql`now() + (${DISPUTE_WINDOW_DAYS} || ' days')::interval`
        : sql`NULL`;

    const inserted = await tx.execute(sql`
      INSERT INTO deposit_ledger_entries
        (account_id, category, entry_type, amount_cents, source_entry_id, status, entry_date,
         description, related_payment_id, period_start, period_end, evidence_url, refund_method,
         idempotency_key, performed_by, performed_by_name, dispute_deadline_at)
      VALUES
        (${accountId}, ${input.category}, ${input.entry_type}, ${input.amount_cents},
         ${input.source_entry_id ?? null}, ${status}, ${
      input.entry_date
    }, ${input.description.trim()},
         ${input.related_payment_id ?? null}, ${input.period_start ?? null}, ${
      input.period_end ?? null
    },
         ${input.evidence_url ?? null}, ${input.refund_method ?? null}, ${input.idempotency_key},
         ${actor.userId}, ${actor.name}, ${deadline})
      RETURNING id
    `);
    await tx.execute(sql`INSERT INTO notifications(user_id,type,title,message,metadata)
      VALUES (${account.boarder_id},'payment',${
      input.category.replaceAll('_', ' ') + ' ' + input.entry_type
    },
        ${
          'PHP ' + (input.amount_cents / 100).toFixed(2) + ' - ' + input.description
        },jsonb_build_object('route','/boarder/deposits'))`);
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
  await db.transaction(async tx => {
    const result = await tx.execute(sql`
    UPDATE deposit_ledger_entries e
    SET status = 'disputed', disputed_at = now(), dispute_reason = ${reason.trim()}
    FROM deposit_accounts da
    WHERE e.id = ${entryId} AND da.id = e.account_id AND da.boarder_id = ${boarderId}
      AND e.entry_type IN ('deduction', 'refund') AND e.status IN ('recorded', 'pending')
      AND (e.entry_type='refund' OR e.dispute_deadline_at > now()) AND da.clearance_status <> 'settled'
    RETURNING e.account_id
  `);
    const row = result.rows[0] as { account_id: number } | undefined;
    if (!row) {
      throw new DepositError(409, 'This entry can no longer be disputed', 'dispute_closed');
    }
    await tx.execute(sql`
    UPDATE deposit_accounts SET clearance_status = 'disputed', updated_at = now()
    WHERE id = ${Number(row.account_id)}
  `);
    await tx.execute(
      sql`UPDATE deposit_settlements SET status='disputed' WHERE account_id=${row.account_id}`
    );
  });
}

export function entryCategory(value: unknown): DepositCategory | null {
  return value === 'security_deposit' || value === 'advance_rent' || value === 'other_refundable'
    ? value
    : null;
}

export async function reconcilePayment(
  db: Database,
  id: number,
  actor: LedgerActor,
  start: string | null,
  end: string | null
) {
  return db.transaction(async tx => {
    const writer = tx as unknown as Database;
    const [bill] = await unlinkedPayments(writer, { landlordId: actor.userId }, id);
    if (!bill || !bill.paid_date || bill.deposit_resolution)
      throw new DepositError(
        409,
        'This payment requires manual review or has already been reconciled'
      );
    await ensureDepositAccount(writer, bill.application_id, false);
    const account = (
      await tx.execute(
        sql`SELECT da.id,app.status FROM deposit_accounts da JOIN applications app ON app.id=da.application_id WHERE da.application_id=${bill.application_id}`
      )
    ).rows[0]!;
    await appendLedgerEntry(
      writer,
      Number(account.id),
      {
        category: bill.charge_type === 'advance' ? 'advance_rent' : 'security_deposit',
        entry_type: 'payment',
        amount_cents: bill.amount_cents,
        entry_date: bill.paid_date,
        description: 'Reconciled payment #' + id,
        period_start: bill.period_start ?? start,
        period_end: bill.period_end ?? end,
        related_payment_id: id,
        idempotency_key: 'bill-' + id,
      },
      actor
    );
    if (account.status === 'ended') await openDepositSettlement(writer, bill.application_id);
  });
}
