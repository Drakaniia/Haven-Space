import { sql } from 'drizzle-orm';

import type { DepositSettlement } from '@haven-space/contracts/deposits';

import type { Database } from '../../../db';
import { DepositError, computeBalances, type LedgerLike } from './balance';
import { ensureDepositAccount } from './accounts';

const UNPAID = sql`('pending', 'awaiting_verification', 'overdue')`;

export async function getDepositSettlement(
  db: Database,
  accountId: number
): Promise<DepositSettlement | null> {
  const result = await db.execute(sql`
    SELECT status, outstanding_rent_cents, unpaid_utilities_cents, unpaid_other_cents,
      total_deductions_cents, total_refundable_cents, total_payable_cents,
      settlement_date, notes, evidence_url
    FROM deposit_settlements WHERE account_id = ${accountId}
  `);
  return (result.rows[0] as unknown as DepositSettlement | undefined) ?? null;
}

async function unpaidDues(db: Database, applicationId: number) {
  const rows = (
    await db.execute(sql`
      SELECT charge_type, COALESCE(SUM(ROUND(amount * 100)), 0)::int AS cents
      FROM payments
      WHERE application_id = ${applicationId} AND status IN ${UNPAID}
      GROUP BY charge_type
    `)
  ).rows as unknown as Array<{ charge_type: string; cents: number }>;
  const by = (type: string) => Number(rows.find(r => r.charge_type === type)?.cents ?? 0);
  const rent = by('rent');
  const utilities = by('utility');
  const total = rows.reduce((sum, r) => sum + Number(r.cents), 0);
  return { rent, utilities, other: total - rent - utilities };
}

async function accountBalances(db: Database, accountId: number) {
  const entries = (
    await db.execute(sql`
      SELECT category, entry_type, amount_cents, status
      FROM deposit_ledger_entries WHERE account_id = ${accountId}
    `)
  ).rows as unknown as LedgerLike[];
  return computeBalances(entries);
}

/**
 * Called when a tenancy ends (checkout). The checkout itself has already completed; this only
 * opens the settlement. An account holding nothing and owing nothing stays `not_required`.
 */
export async function openDepositSettlement(db: Database, applicationId: number): Promise<void> {
  await ensureDepositAccount(db, applicationId);
  const acct = (
    await db.execute(sql`SELECT id, clearance_status FROM deposit_accounts WHERE application_id = ${applicationId}`)
  ).rows[0] as { id: number; clearance_status: string } | undefined;
  if (!acct || acct.clearance_status !== 'not_required') return;

  const accountId = Number(acct.id);
  const held = (await accountBalances(db, accountId)).reduce((s, b) => s + b.remaining_cents, 0);
  const dues = await unpaidDues(db, applicationId);
  if (held <= 0 && dues.rent + dues.utilities + dues.other <= 0) return;

  await db.execute(sql`
    INSERT INTO deposit_settlements
      (account_id, outstanding_rent_cents, unpaid_utilities_cents, unpaid_other_cents)
    VALUES (${accountId}, ${dues.rent}, ${dues.utilities}, ${dues.other})
    ON CONFLICT (account_id) DO NOTHING
  `);
  await db.execute(sql`
    UPDATE deposit_accounts SET clearance_status = 'pending_settlement', updated_at = now()
    WHERE id = ${accountId}
  `);
}

/** Opens settlements for every tenancy a bulk end (auto-finalize) just closed. */
export async function openDepositSettlements(db: Database, applicationIds: number[]) {
  for (const id of applicationIds) await openDepositSettlement(db, id);
}

/**
 * Landlord submits the settlement. Remaining balances become pending refunds (boarder gets the
 * dispute window) and the account moves to `for_review`; it is settled once the window closes.
 */
export async function submitSettlement(
  db: Database,
  accountId: number,
  actor: { userId: number; name: string },
  input: { notes: string | null; evidence_url: string | null; refund_method: string | null }
): Promise<void> {
  await db.transaction(async tx => {
    const acct = (
      await tx.execute(sql`
        SELECT id, application_id, clearance_status FROM deposit_accounts
        WHERE id = ${accountId} FOR UPDATE
      `)
    ).rows[0] as { application_id: number; clearance_status: string } | undefined;
    if (!acct) throw new DepositError(404, 'Deposit account not found', 'not_found');
    if (acct.clearance_status !== 'pending_settlement') {
      throw new DepositError(409, 'This settlement is not waiting for the landlord', 'bad_state');
    }

    const balances = await accountBalances(tx as unknown as Database, accountId);
    const dues = await unpaidDues(tx as unknown as Database, Number(acct.application_id));
    const refundable = balances.filter(b => b.remaining_cents > 0 && b.category !== 'advance_rent');
    const refundCents = refundable.reduce((s, b) => s + b.remaining_cents, 0);
    const deducted = balances.reduce((s, b) => s + b.deducted_cents, 0);
    const owed = dues.rent + dues.utilities + dues.other;

    for (const b of refundable) {
      await tx.execute(sql`
        INSERT INTO deposit_ledger_entries
          (account_id, category, entry_type, amount_cents, status, entry_date, description,
           refund_method, idempotency_key, performed_by, performed_by_name, dispute_deadline_at)
        VALUES (${accountId}, ${b.category}, 'refund', ${b.remaining_cents}, 'pending',
          to_char(now(), 'YYYY-MM-DD'), 'Checkout settlement refund', ${input.refund_method},
          ${`settlement-${accountId}-${b.category}`}, ${actor.userId}, ${actor.name},
          now() + interval '7 days')
        ON CONFLICT DO NOTHING
      `);
    }

    await tx.execute(sql`
      UPDATE deposit_settlements SET status = 'for_review', total_deductions_cents = ${deducted},
        total_refundable_cents = ${refundCents}, total_payable_cents = ${owed},
        settlement_date = to_char(now(), 'YYYY-MM-DD'), notes = ${input.notes},
        evidence_url = ${input.evidence_url}, settled_by = ${actor.userId}, updated_at = now()
      WHERE account_id = ${accountId}
    `);
    await tx.execute(sql`
      UPDATE deposit_accounts SET clearance_status = 'for_review', updated_at = now()
      WHERE id = ${accountId}
    `);
  });
}

/**
 * Lazy close-out, same pattern as `finalizeDueTenancies`: any read of the deposit pages first
 * completes refunds whose dispute window passed and settles accounts with nothing left open.
 */
export async function closeElapsedSettlements(db: Database): Promise<void> {
  await db.execute(sql`
    UPDATE deposit_ledger_entries
    SET status = 'completed', confirmed_at = now()
    WHERE entry_type = 'refund' AND status = 'pending' AND dispute_deadline_at <= now()
  `);
  const settled = await db.execute(sql`
    UPDATE deposit_accounts da SET clearance_status = 'settled', updated_at = now()
    WHERE da.clearance_status = 'for_review'
      AND NOT EXISTS (
        SELECT 1 FROM deposit_ledger_entries e
        WHERE e.account_id = da.id AND e.status IN ('pending', 'disputed')
      )
    RETURNING da.id
  `);
  const ids = (settled.rows as Array<{ id: number }>).map(r => Number(r.id));
  if (ids.length === 0) return;
  await db.execute(sql`
    UPDATE deposit_settlements SET status = 'settled', settled_at = now(), updated_at = now()
    WHERE account_id IN (${sql.join(ids.map(id => sql`${id}`), sql`, `)})
  `);
}
