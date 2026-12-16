/**
 * Utility bill corrections (issue #100): change a published bill without rewriting
 * paid history.
 */
import { centsToPesos, pesosToCents, reconcileShare } from './utility-bill-math';
import { insertNotification } from './notify';
import {
  OPEN,
  insertShareStatement,
  rebuildSnapshot,
  snapshotStatements,
} from './utility-bill-writes';
import {
  UtilityBillError,
  listBillTenants,
  listShareCharges,
  logBillEvent,
  summarizeShare,
  type BillTenantInput,
  type UtilityBillRow,
} from './utility-bills';

export interface BillChangeInput {
  title?: string;
  description?: string | null;
  category?: string;
  image_url?: string | null;
  due_date?: string;
  total_cents?: number;
  allocation_method?: 'equal' | 'manual';
  tenants?: BillTenantInput[];
}

export interface ShareChange {
  boarder_id: number;
  before: number;
  after: number;
  included_before: boolean;
  included_after: boolean;
  paid: number;
  refund_due: number;
  action: 'none' | 'new_share' | 'update_share' | 'extra_charge' | 'remove_share' | 'refund';
  blocked: boolean;
}

/**
 * Correct a published bill. With `dryRun` only the per-tenant diff comes back, so the
 * landlord confirms exactly what changes. Paid charges are never rewritten: a raise
 * becomes an extra charge, a cut on a paid share becomes a refund due.
 */
export async function changePublishedBill(
  db: D1Database,
  bill: UtilityBillRow,
  input: BillChangeInput,
  actorId: number,
  dryRun: boolean
): Promise<ShareChange[]> {
  if (bill.status !== 'published') {
    throw new UtilityBillError(409, 'Only a published bill can be corrected', 'not_published');
  }
  const next: UtilityBillRow = {
    ...bill,
    title: input.title ?? bill.title,
    description: input.description === undefined ? bill.description : input.description,
    category: input.category ?? bill.category,
    image_url: input.image_url === undefined ? bill.image_url : input.image_url,
    due_date: input.due_date ?? bill.due_date,
    total_cents: input.total_cents ?? bill.total_cents,
    allocation_method: input.allocation_method ?? bill.allocation_method,
  };
  const current = await listBillTenants(db, bill.id);
  const rows = await rebuildSnapshot(db, next, current, input.tenants);
  const charges = await listShareCharges(db, bill.id);
  const before = new Map(current.map(row => [row.boarder_id, row]));
  const plans = rows.map(row => {
    const own = charges.filter(charge => charge.boarder_id === row.boarder_id);
    const old = before.get(row.boarder_id);
    const paid = summarizeShare(own, row).paid_cents;
    const plan = reconcileShare({
      targetCents: row.included ? row.amount_cents : 0,
      paidCents: paid,
      refundedCents: row.refunded_cents,
      open: own
        .filter(charge => OPEN.includes(charge.status))
        .map(charge => ({
          id: charge.id,
          amountCents: pesosToCents(charge.amount) ?? 0,
          status: charge.status,
        })),
    });
    const wasIncluded = Boolean(old?.included);
    const action: ShareChange['action'] =
      plan.refundDueCents > 0 &&
      plan.refundDueCents !== summarizeShare(own, old ?? row).refund_due_cents
        ? 'refund'
        : plan.createCents > 0
        ? paid > 0
          ? 'extra_charge'
          : 'new_share'
        : plan.updates.length > 0
        ? 'update_share'
        : plan.cancels.length > 0
        ? 'remove_share'
        : 'none';
    const change: ShareChange = {
      boarder_id: row.boarder_id,
      before: centsToPesos(old?.included ? old.amount_cents : 0),
      after: centsToPesos(row.included ? row.amount_cents : 0),
      included_before: wasIncluded,
      included_after: Boolean(row.included),
      paid: centsToPesos(paid),
      refund_due: centsToPesos(plan.refundDueCents),
      action,
      blocked: plan.blocked,
    };
    return { row, plan, change };
  });
  const changes = plans.map(plan => plan.change);
  if (dryRun) {
    return changes;
  }
  if (changes.some(change => change.blocked)) {
    throw new UtilityBillError(
      409,
      'Review the pending payment claims on this bill before changing those shares',
      'pending_verification'
    );
  }

  await db.batch([
    db
      .prepare(
        `
          UPDATE utility_bills
          SET title = ?, description = ?, category = ?, image_url = ?, due_date = ?,
              total_cents = ?, allocation_method = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'published'
        `
      )
      .bind(
        next.title,
        next.description,
        next.category,
        next.image_url,
        next.due_date,
        next.total_cents,
        next.allocation_method,
        bill.id
      ),
    ...snapshotStatements(db, bill.id, rows),
    // Title and due date follow onto every still-open share.
    db
      .prepare(
        `
          UPDATE payments SET description = ?, due_date = ?, updated_at = CURRENT_TIMESTAMP
          WHERE utility_bill_id = ? AND status IN ('pending', 'awaiting_verification', 'overdue')
        `
      )
      .bind(next.title, next.due_date, bill.id),
    ...plans.flatMap(({ row, plan, change }) => [
      ...plan.updates.map(update =>
        db
          .prepare('UPDATE payments SET amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
          .bind(centsToPesos(update.amountCents), update.id)
      ),
      ...plan.cancels.map(id =>
        db
          .prepare(
            "UPDATE payments SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?"
          )
          .bind(id)
      ),
      ...(plan.createCents > 0
        ? [
            insertShareStatement(
              db,
              next,
              row,
              plan.createCents,
              change.action === 'extra_charge' ? `${next.title} (adjustment)` : next.title,
              actorId
            ),
          ]
        : []),
    ]),
  ]);

  for (const change of changes) {
    if (change.action === 'none' && change.before === change.after) {
      continue;
    }
    await insertNotification(db, {
      userId: change.boarder_id,
      type: 'utility_bill',
      title: `Bill updated: ${next.title}`,
      message: !change.included_after
        ? change.refund_due > 0
          ? `You were removed from this bill. ₱${change.refund_due.toFixed(
              2
            )} will be refunded to you.`
          : 'You were removed from this bill and owe nothing on it.'
        : change.refund_due > 0
        ? `Your share changed to ₱${change.after.toFixed(2)}. ₱${change.refund_due.toFixed(
            2
          )} will be refunded to you.`
        : `Your share changed from ₱${change.before.toFixed(2)} to ₱${change.after.toFixed(
            2
          )}, due ${next.due_date}.`,
      metadata: { bill_id: bill.id, amount: change.after, refund_due: change.refund_due },
    });
  }
  await logBillEvent(db, bill.id, actorId, 'corrected', {
    fields: Object.keys(input).filter(key => key !== 'tenants'),
    changes: changes.filter(change => change.action !== 'none' || change.before !== change.after),
  });
  return changes;
}
