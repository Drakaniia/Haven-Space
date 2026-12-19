import { sql } from 'drizzle-orm';
import type { DeletionEligibility, DeletionCheck } from '@haven-space/contracts/deposits';
import type { Database } from '../../../db';
import type { AuthenticatedUser } from '../../../lib/auth';
import { HttpError } from '../../../lib/http';
import { computeBalances, type LedgerLike } from '../../deposits/repositories/balance';

export async function eligibility(
  db: Database,
  user: AuthenticatedUser
): Promise<DeletionEligibility> {
  const id = user.user_id;
  const landlord = user.role === 'landlord';
  const owner = landlord ? sql`landlord_id=${id}` : sql`boarder_id=${id}`;
  const checks: DeletionCheck[] = [];
  function check(key: string, label: string, blocked: boolean, reason: string) {
    checks.push({ key, label, passed: !blocked, reason: blocked ? reason : null });
  }
  const result = await db.execute(sql`SELECT
 EXISTS(SELECT FROM applications WHERE ${owner} AND deleted_at IS NULL AND status IN ('accepted','approved','confirmed')) AS tenant,
 EXISTS(SELECT FROM applications WHERE ${owner} AND deleted_at IS NULL AND status='pending') AS applications,
 EXISTS(SELECT FROM properties WHERE landlord_id=${id} AND deleted_at IS NULL) AS owned,
 EXISTS(SELECT FROM property_access WHERE landlord_id=${id} AND removed_at IS NULL) AS shared,
 EXISTS(SELECT FROM amenity_usage_logs WHERE status='pending_approval' AND
 (boarder_id=${id} OR property_id IN (SELECT id FROM properties WHERE landlord_id=${id}))) AS amenities,
 EXISTS(SELECT FROM payments p WHERE ${owner} AND p.status='paid' AND charge_type IN ('advance','deposit')
 AND NOT EXISTS (SELECT FROM deposit_ledger_entries e WHERE e.related_payment_id=p.id AND e.entry_type='payment')) AS legacy,
 (SELECT COALESCE(SUM(round((amount+COALESCE(late_fee,0))*100)),0) FROM payments WHERE ${owner}
 AND status NOT IN ('paid','cancelled','waived')) AS due`);
  const row = result.rows[0]!;
  const amount = (n: number) => 'PHP ' + (n / 100).toFixed(2);
  check(
    'tenancy',
    'No active tenancy or occupancy',
    !!row.tenant,
    'Complete checkout for all active or accepted tenancies.'
  );
  check(
    'applications',
    'No pending applications',
    !!row.applications,
    'Resolve pending applications first.'
  );
  if (landlord) {
    check(
      'owned',
      'No owned properties',
      !!row.owned,
      'Contact an administrator to transfer ownership, including unpublished and empty properties.'
    );
    check(
      'managed',
      'No shared management',
      !!row.shared,
      'Ask an administrator to remove your management responsibilities.'
    );
  }
  check(
    'bills',
    'No unpaid bills',
    Number(row.due) > 0,
    'Outstanding bills total ' + amount(Number(row.due)) + '.'
  );
  check('amenities', 'No pending charges', !!row.amenities, 'Resolve pending amenity charges.');
  check(
    'legacy',
    'All payments reconciled',
    !!row.legacy,
    'Reconcile earlier deposit or advance payments with the landlord before deletion.'
  );
  const records = (
    await db.execute(sql`SELECT da.id,da.clearance_status,e.category,e.entry_type,e.amount_cents,e.status
 FROM deposit_accounts da LEFT JOIN deposit_ledger_entries e ON e.account_id=da.id WHERE ${owner}`)
  ).rows as unknown as (LedgerLike & { id: number; clearance_status: string })[];
  const balances = Array.from(new Set(records.map(r => r.id))).flatMap(account =>
    computeBalances(records.filter(r => r.id === account))
  );
  const held = (advance: boolean) =>
    balances
      .filter(b => (b.category === 'advance_rent') === advance)
      .reduce((n, b) => n + b.remaining_cents, 0);
  const refunds = balances.reduce((n, b) => n + b.pending_refund_cents, 0);
  const disputed = records.some(r => r.status === 'disputed' || r.clearance_status === 'disputed');
  const review = records.some(r => r.clearance_status === 'for_review');
  const pending = records.some(r => r.clearance_status === 'pending_settlement');
  const explain = (n: number) =>
    amount(n) + ' remains unresolved. Coordinate financial clearance with the landlord.';
  check('deposits', 'No deposits held', held(false) > 0, explain(held(false)));
  check('advance', 'No unused advance rent', held(true) > 0, explain(held(true)));
  check('refund', 'No pending refunds', refunds > 0, explain(refunds));
  check(
    'dispute',
    'No unresolved disputes',
    disputed,
    'Resolve disputed transactions before deleting your account.'
  );
  check(
    'settlement',
    'Final review complete',
    pending || review,
    'Finish the checkout settlement and boarder review.'
  );
  const unresolved = held(true) + held(false) + refunds;
  return {
    eligible: checks.every(c => c.passed),
    checks,
    unresolved_cents: unresolved,
    clearance_status: disputed
      ? 'disputed'
      : review
      ? 'for_review'
      : pending || unresolved || row.legacy || Number(row.due) || row.amenities
      ? 'pending_settlement'
      : records.length
      ? 'settled'
      : 'not_required',
  };
}

export async function deleteClearedAccount(
  db: Database,
  user: AuthenticatedUser,
  credential: { password_hash: string | null; google_id: string | null }
) {
  await db.transaction(
    async tx => {
      const id = user.user_id;
      const lock =
        await tx.execute(sql`SELECT id FROM users WHERE id=${id} AND role=${user.role} AND deleted_at IS NULL
 AND password_hash IS NOT DISTINCT FROM ${credential.password_hash} AND google_id IS NOT DISTINCT FROM ${credential.google_id} FOR UPDATE`);
      if (!lock.rows.length) throw new HttpError(409, 'Account changed. Sign in again.');
      await tx.execute(
        sql`SELECT id FROM deposit_accounts WHERE boarder_id=${id} OR landlord_id=${id} FOR UPDATE`
      );
      const state = await eligibility(tx as unknown as Database, user);
      if (!state.eligible)
        throw new HttpError(409, 'Resolve the outstanding responsibilities first.');
      await tx.execute(sql`DELETE FROM password_reset_requests WHERE user_id=${id}`);
      await tx.execute(sql`DELETE FROM notification_preferences WHERE user_id=${id}`);
      await tx.execute(sql`DELETE FROM boarder_profiles WHERE user_id=${id}`);
      await tx.execute(sql`DELETE FROM landlord_profiles WHERE user_id=${id}`);
      await tx.execute(sql`DELETE FROM roommate_profiles WHERE user_id=${id}`);
      await tx.execute(sql`UPDATE users SET first_name='Deleted',last_name='Account',email=${
        'deleted-' + crypto.randomUUID() + '@example.invalid'
      },
 password_hash='',google_id=NULL,google_picture=NULL,avatar_url=NULL,phone_number=NULL,
 account_status='deleted',email_verified=false,is_verified=false,deleted_at=now(),anonymized_at=now(),updated_at=now() WHERE id=${id}`);
    },
    { isolationLevel: 'serializable' }
  );
}
