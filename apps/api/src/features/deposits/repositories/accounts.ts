import { sql, type SQL } from 'drizzle-orm';

import type {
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
export async function ensureDepositAccount(db: Database, applicationId: number): Promise<void> {
  await db.execute(sql`
    INSERT INTO deposit_accounts
      (application_id, boarder_id, landlord_id, property_id, room_id, policy_snapshot, policy_version)
    SELECT app.id, app.boarder_id, p.landlord_id, p.id, app.room_id,
      COALESCE(to_jsonb(dp) - 'id' - 'created_at' - 'updated_at' - 'updated_by', '{}'::jsonb),
      COALESCE(dp.version, 0)
    FROM applications app
    JOIN rooms r ON r.id = app.room_id
    JOIN properties p ON p.id = r.property_id
    LEFT JOIN deposit_policies dp ON dp.property_id = p.id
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
  access: { landlordId: number } | { boarderId: number }
): Promise<DepositAccountDetail | null> {
  const who =
    'landlordId' in access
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

  return { ...account, entries, settlement: await getDepositSettlement(db, accountId) };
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
