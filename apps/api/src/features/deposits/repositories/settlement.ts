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
  const settlement = result.rows[0] as unknown as DepositSettlement | undefined;
  if (!settlement) return null;
  if (settlement.status === 'pending_settlement' || settlement.status === 'disputed') {
    const acct = await db.execute(
      sql`SELECT application_id FROM deposit_accounts WHERE id=${accountId}`
    );
    const dues = await unpaidDues(db, Number(acct.rows[0]?.application_id));
    const balances = await accountBalances(db, accountId);
    return {
      ...settlement,
      outstanding_rent_cents: dues.rent,
      unpaid_utilities_cents: dues.utilities,
      unpaid_other_cents: dues.other,
      total_payable_cents: dues.rent + dues.utilities + dues.other,
      total_deductions_cents: balances.reduce((n, b) => n + b.deducted_cents, 0),
      total_refundable_cents: balances.reduce(
        (n, b) => n + b.remaining_cents + b.pending_refund_cents,
        0
      ),
    };
  }
  return settlement;
}

async function unpaidDues(db: Database, applicationId: number) {
  const rows = (
    await db.execute(sql`
      SELECT charge_type, COALESCE(SUM(ROUND((amount + COALESCE(late_fee,0)) * 100)), 0)::int AS cents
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
    await db.execute(
      sql`SELECT id, clearance_status FROM deposit_accounts WHERE application_id = ${applicationId}`
    )
  ).rows[0] as { id: number; clearance_status: string } | undefined;
  if (!acct || acct.clearance_status !== 'not_required') return;

  const accountId = Number(acct.id);
  const held = (await accountBalances(db, accountId)).reduce((s, b) => s + b.remaining_cents, 0);
  const dues = await unpaidDues(db, applicationId);
  if (
    held <= 0 &&
    dues.rent + dues.utilities + dues.other <= 0 &&
    !(
      await db.execute(
        sql`SELECT 1 FROM deposit_ledger_entries WHERE account_id=${accountId} LIMIT 1`
      )
    ).rows.length
  )
    return;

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
 * Historical behavior before explicit approval in #103:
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
    if (balances.some(b => b.remaining_cents > 0 || b.pending_refund_cents > 0)) {
      throw new DepositError(
        409,
        'Record all applications and obtain refund confirmations before final review'
      );
    }
    const refundCents = balances.reduce((sum, b) => sum + b.refunded_cents, 0);
    const deducted = balances.reduce((s, b) => s + b.deducted_cents, 0);
    const owed = dues.rent + dues.utilities + dues.other;
    if (owed) throw new DepositError(409, 'Resolve outstanding bills first');
    if (input.evidence_url && !input.evidence_url.startsWith('https://'))
      throw new DepositError(400, 'Use an HTTPS evidence link');
    if (!input.notes) throw new DepositError(400, 'Enter the final settlement notes');

    await tx.execute(sql`INSERT INTO notifications(user_id,type,title,message)
      SELECT boarder_id,'payment','Review final settlement',${input.notes} FROM deposit_accounts WHERE id=${accountId}`);
    await tx.execute(sql`
      UPDATE deposit_settlements SET status = 'for_review', outstanding_rent_cents = ${dues.rent},
        unpaid_utilities_cents = ${dues.utilities}, unpaid_other_cents = ${dues.other},total_deductions_cents = ${deducted},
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
 * Replaced legacy behavior in #103. Boarder approval is now required. Previously:
 * Lazy close-out, same pattern as `finalizeDueTenancies`: any read of the deposit pages first
 * completes refunds whose dispute window passed and settles accounts with nothing left open.
 */
export async function reviewSettlement(
  db: Database,
  id: number,
  boarder: number,
  dispute: string | null
) {
  await db.transaction(async tx => {
    const status = dispute ? 'disputed' : 'settled';
    const updated =
      await tx.execute(sql`UPDATE deposit_accounts SET clearance_status=${status}, updated_at=now()
      WHERE id=${id} AND boarder_id=${boarder} AND clearance_status='for_review'
      AND NOT EXISTS (SELECT FROM payments WHERE application_id=deposit_accounts.application_id AND status IN ${UNPAID})
      RETURNING id`);
    if (!updated.rows.length) throw new DepositError(409, 'Settlement is not ready for review');
    await tx.execute(sql`UPDATE deposit_settlements SET status=${status}, updated_at=now(),
      notes=concat_ws(E'\n',notes,${dispute}::text), settled_at=CASE WHEN ${status}='settled' THEN now() END
      WHERE account_id=${id}`);
  });
}

export async function confirmRefund(db: Database, entry: number, boarder: number) {
  const updated =
    await db.execute(sql`UPDATE deposit_ledger_entries e SET status='completed',confirmed_at=now()
    FROM deposit_accounts da WHERE da.id=e.account_id AND da.boarder_id=${boarder}
    AND e.id=${entry} AND e.entry_type='refund' AND e.status='pending' RETURNING e.id`);
  if (!updated.rows.length) throw new DepositError(409, 'No pending refund for this account');
}
