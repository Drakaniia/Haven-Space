import { sql, type SQL } from 'drizzle-orm';

import type {
  UnlinkedPayment,
  DepositAccountDetail,
  DepositAccountSummary,
  DepositLedgerEntry,
} from '@haven-space/contracts/deposits';

import type { Database } from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { computeBalances } from './balance';
import { getDepositSettlement } from './settlement';

/**
 * One account per tenancy, created when the booking is confirmed. The property policy is
 * copied into `policy_snapshot` so later policy edits never reach an existing tenancy.
 * Idempotent: the unique index on `application_id` makes a repeat call a no-op.
 */
export async function ensureDepositAccount(
  db: Database,
  applicationId: number,
  snapshot = true
): Promise<void> {
  await db.execute(sql`
    INSERT INTO deposit_accounts
      (application_id, boarder_id, landlord_id, property_id, room_id, policy_snapshot, policy_version)
    SELECT app.id, app.boarder_id, p.landlord_id, p.id, app.room_id,
      COALESCE(to_jsonb(dp) - 'id' - 'created_at' - 'updated_at' - 'updated_by', '{}'::jsonb) || jsonb_build_object('rent_cents',round(r.price*100)),
      COALESCE(dp.version, 0)
    FROM applications app
    JOIN rooms r ON r.id = app.room_id
    JOIN properties p ON p.id = r.property_id
    LEFT JOIN deposit_policies dp ON dp.property_id = p.id AND ${snapshot}
    WHERE app.id = ${applicationId}
    ON CONFLICT (application_id) DO NOTHING
  `);
}

interface AccountRow {
  id: number;
  application_id: number;
  boarder_id: number;
  boarder_name: string;
  property_id: number;
  property_name: string;
  room_name: string | null;
  clearance_status: DepositAccountSummary['clearance_status'];
  policy_snapshot: Record<string, unknown>;
}

async function selectAccounts(db: Database, where: SQL): Promise<DepositAccountSummary[]> {
  const result = await db.execute(sql`
    SELECT da.id, da.application_id, da.boarder_id,
      btrim(u.first_name || ' ' || u.last_name) AS boarder_name,
      da.property_id, p.title AS property_name, r.room_number AS room_name,
      da.clearance_status, da.policy_snapshot
    FROM deposit_accounts da
    JOIN properties p ON p.id = da.property_id
    JOIN users u ON u.id = da.boarder_id
    LEFT JOIN rooms r ON r.id = da.room_id
    WHERE ${where}
    ORDER BY da.created_at DESC
  `);
  const rows = result.rows as unknown as AccountRow[];
  if (rows.length === 0) return [];

  const ids = sql.join(
    rows.map(r => sql`${Number(r.id)}`),
    sql`, `
  );
  const entries = (
    await db.execute(sql`
      SELECT account_id, category, entry_type, amount_cents, status
      FROM deposit_ledger_entries WHERE account_id IN (${ids})
    `)
  ).rows as unknown as Array<{
    account_id: number;
    category: string;
    entry_type: string;
    amount_cents: number;
    status: string;
  }>;

  return rows.map(row => ({
    ...row,
    id: Number(row.id),
    application_id: Number(row.application_id),
    boarder_id: Number(row.boarder_id),
    property_id: Number(row.property_id),
    balances: computeBalances(entries.filter(e => Number(e.account_id) === Number(row.id))),
  }));
}

export function listLandlordAccounts(db: Database, landlordId: number, propertyId?: number) {
  const scope = propertyId ? sql` AND da.property_id = ${propertyId}` : sql``;
  return selectAccounts(db, sql`${accessiblePropertyCondition(landlordId, 'p')}${scope}`);
}

export function listBoarderAccounts(db: Database, boarderId: number) {
  return selectAccounts(db, sql`da.boarder_id = ${boarderId}`);
}

export async function getAccountDetail(
  db: Database,
  accountId: number,
  access: { landlordId: number } | { boarderId: number } | { admin: true }
): Promise<DepositAccountDetail | null> {
  const who =
    'admin' in access
      ? sql`true`
      : 'landlordId' in access
      ? accessiblePropertyCondition(access.landlordId, 'p')
      : sql`da.boarder_id = ${access.boarderId}`;
  const [account] = await selectAccounts(db, sql`da.id = ${accountId} AND ${who}`);
  if (!account) return null;

  const entries = (
    await db.execute(sql`
      SELECT id, category, entry_type, amount_cents, source_entry_id, status, entry_date,
        description, related_payment_id, period_start, period_end, evidence_url, refund_method,
        performed_by_name, dispute_deadline_at, confirmed_at, disputed_at, dispute_reason, created_at
      FROM deposit_ledger_entries WHERE account_id = ${accountId}
      ORDER BY created_at DESC, id DESC
    `)
  ).rows as unknown as DepositLedgerEntry[];

  const bills = (
    await db.execute(sql`SELECT id,charge_type,round((amount+COALESCE(late_fee,0))*100)::int AS amount_cents,
    period_start,period_end FROM payments WHERE application_id=${account.application_id} AND status IN ('pending','overdue')
    AND charge_type NOT IN ('deposit','advance') ORDER BY due_date`)
  ).rows as unknown as DepositAccountDetail['bills'];
  return { ...account, bills, entries, settlement: await getDepositSettlement(db, accountId) };
}

/** True when the landlord owns the account's property or has shared access to it. */
export async function landlordCanAccessAccount(
  db: Database,
  accountId: number,
  landlordId: number
): Promise<boolean> {
  const result = await db.execute(sql`
    SELECT 1 FROM deposit_accounts da
    JOIN properties p ON p.id = da.property_id
    WHERE da.id = ${accountId} AND ${accessiblePropertyCondition(landlordId, 'p')}
  `);
  return result.rows.length > 0;
}

export async function unlinkedPayments(
  db: Database,
  access: { landlordId: number } | { boarderId: number },
  billId?: number
) {
  const scope =
    'landlordId' in access
      ? accessiblePropertyCondition(access.landlordId, 'p')
      : sql`pay.boarder_id=${access.boarderId}`;
  const rows =
    await db.execute(sql`SELECT pay.id,pay.application_id,concat_ws(' ',u.first_name,u.last_name) AS boarder_name,p.title AS property_name,
 round(pay.amount*100)::int AS amount_cents, pay.charge_type, to_char(pay.paid_date AT TIME ZONE 'Asia/Manila','YYYY-MM-DD') AS paid_date,
 pay.period_start,pay.period_end,pay.deposit_resolution
 FROM payments pay JOIN applications app ON app.id=pay.application_id AND app.boarder_id=pay.boarder_id
 JOIN rooms r ON r.id=app.room_id JOIN properties p ON p.id=r.property_id AND p.id=pay.property_id
 JOIN users u ON u.id=pay.boarder_id WHERE ${scope} AND pay.status='paid' AND pay.charge_type IN ('deposit','advance')
 AND NOT EXISTS (SELECT FROM deposit_ledger_entries e WHERE e.related_payment_id=pay.id AND e.entry_type='payment')
 ${billId ? sql`AND pay.id=${billId}` : sql``} ORDER BY pay.id`);
  return rows.rows as unknown as UnlinkedPayment[];
}
