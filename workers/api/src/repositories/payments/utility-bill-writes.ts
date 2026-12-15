/**
 * Utility bill writes (issue #100): save a draft, publish it (one `payments` row per
 * included tenant, in one batch), correct it after publishing without rewriting paid
 * history, cancel it, and settle a refund owed after a correction.
 */
import { manilaToday } from './helpers';
import { insertNotification } from './notify';
import { createSubmission, settleCharge } from './submissions';
import { centsToPesos, pesosToCents, reconcileShare } from './utility-bill-math';
import {
  UtilityBillError,
  billRoomIds,
  buildTenantSnapshot,
  listBillTenants,
  listEligibleTenants,
  listShareCharges,
  logBillEvent,
  summarizeShare,
  type BillTenantInput,
  type BillTenantRow,
  type UtilityBillRow,
} from './utility-bills';

export interface BillFieldsInput {
  property_id: number;
  category: string;
  title: string;
  description: string | null;
  total_cents: number;
  period_start: string;
  period_end: string;
  due_date: string;
  room_ids: number[];
  allocation_method: 'equal' | 'manual';
  collection_mode: 'app' | 'manual';
  image_url: string | null;
}

const OPEN = ['pending', 'awaiting_verification', 'overdue'];

function snapshotStatements(db: D1Database, billId: number, rows: BillTenantRow[]) {
  return [
    db.prepare('DELETE FROM utility_bill_tenants WHERE bill_id = ?').bind(billId),
    ...rows.map(row =>
      db
        .prepare(
          `
            INSERT INTO utility_bill_tenants (
              bill_id, boarder_id, application_id, room_id, included, exclusion_reason,
              amount_cents, collected, refunded_cents
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `
        )
        .bind(
          billId,
          row.boarder_id,
          row.application_id,
          row.room_id,
          row.included,
          row.exclusion_reason,
          row.amount_cents,
          row.collected,
          row.refunded_cents
        )
    ),
  ];
}

function insertShareStatement(
  db: D1Database,
  bill: UtilityBillRow,
  row: BillTenantRow,
  cents: number,
  description: string,
  actorId: number
) {
  return db
    .prepare(
      `
        INSERT INTO payments (
          boarder_id, landlord_id, room_id, property_id, application_id, charge_type,
          description, amount, due_date, period_start, period_end, status, created_by,
          utility_bill_id, created_at, updated_at
        )
        SELECT ?, p.landlord_id, ?, p.id, ?, 'utility', ?, ?, ?, ?, ?, 'pending', ?, ?,
               CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        FROM properties p WHERE p.id = ?
      `
    )
    .bind(
      row.boarder_id,
      row.room_id,
      row.application_id,
      description,
      centsToPesos(cents),
      bill.due_date,
      bill.period_start,
      bill.period_end,
      actorId,
      bill.id,
      bill.property_id
    );
}

/** Create or overwrite a draft. Drafts may be incomplete; publish validates fully. */
export async function saveDraft(
  db: D1Database,
  billId: number | null,
  fields: BillFieldsInput,
  choices: BillTenantInput[],
  actorId: number
): Promise<number> {
  const eligible = await listEligibleTenants(
    db,
    fields.property_id,
    fields.room_ids,
    fields.period_start,
    fields.period_end
  );
  const rows = buildTenantSnapshot(eligible, choices, fields.total_cents, fields.allocation_method, false);
  const values = [
    fields.category,
    fields.title,
    fields.description,
    fields.total_cents,
    fields.period_start,
    fields.period_end,
    fields.due_date,
    JSON.stringify(fields.room_ids),
    fields.allocation_method,
    fields.collection_mode,
    fields.image_url,
  ];
  let id = billId;
  if (id === null) {
    const result = await db
      .prepare(
        `
          INSERT INTO utility_bills (
            category, title, description, total_cents, period_start, period_end, due_date,
            room_ids, allocation_method, collection_mode, image_url, property_id, created_by
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `
      )
      .bind(...values, fields.property_id, actorId)
      .run();
    id = Number(result.meta.last_row_id);
    await logBillEvent(db, id, actorId, 'created');
  } else {
    await db
      .prepare(
        `
          UPDATE utility_bills
          SET category = ?, title = ?, description = ?, total_cents = ?, period_start = ?,
              period_end = ?, due_date = ?, room_ids = ?, allocation_method = ?,
              collection_mode = ?, image_url = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'draft'
        `
      )
      .bind(...values, id)
      .run();
  }
  await db.batch(snapshotStatements(db, id, rows));
  return id;
}

async function rebuildSnapshot(db: D1Database, bill: UtilityBillRow, current: BillTenantRow[], choices?: BillTenantInput[]) {
  const eligible = await listEligibleTenants(
    db,
    bill.property_id,
    billRoomIds(bill),
    bill.period_start,
    bill.period_end
  );
  const resolved =
    choices ??
    current.map(row => ({
      boarder_id: row.boarder_id,
      included: Boolean(row.included),
      exclusion_reason: row.exclusion_reason,
      amount: centsToPesos(row.amount_cents),
      collected: Boolean(row.collected),
    }));
  const rows = buildTenantSnapshot(eligible, resolved, bill.total_cents, bill.allocation_method, true);
  const previous = new Map(current.map(row => [row.boarder_id, row]));
  // Refunds already handed back follow the tenant across corrections.
  return rows.map(row => ({ ...row, refunded_cents: previous.get(row.boarder_id)?.refunded_cents ?? 0 }));
}

export async function publishBill(
  db: D1Database,
  bill: UtilityBillRow,
  actorId: number,
  collectedOn: string
): Promise<void> {
  if (bill.status !== 'draft') {
    throw new UtilityBillError(409, 'Only a draft can be published', 'not_draft');
  }
  if (bill.total_cents <= 0) {
    throw new UtilityBillError(422, 'Enter the bill total');
  }
  const rows = await rebuildSnapshot(db, bill, await listBillTenants(db, bill.id));
  const included = rows.filter(row => row.included && row.amount_cents > 0);
  await db.batch([
    ...snapshotStatements(db, bill.id, rows),
    ...included.map(row => insertShareStatement(db, bill, row, row.amount_cents, bill.title, actorId)),
    db
      .prepare(
        `
          UPDATE utility_bills
          SET status = 'published', published_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'draft'
        `
      )
      .bind(bill.id),
  ]);

  const charges = await listShareCharges(db, bill.id);
  for (const row of included) {
    const charge = charges.find(item => item.boarder_id === row.boarder_id);
    const amount = centsToPesos(row.amount_cents);
    const collected = bill.collection_mode === 'manual' && row.collected && charge;
    if (collected) {
      await createSubmission(db, {
        chargeId: charge.id,
        amount,
        submittedBy: actorId,
        method: 'cash',
        reference: 'Cash',
        notes: 'Collected by landlord',
        status: 'verified',
        verifiedBy: actorId,
        verifiedAt: collectedOn,
      });
      await settleCharge(db, charge.id, {
        paymentMethod: 'cash',
        reference: 'Cash',
        paidDate: collectedOn,
        notes: 'Collected by landlord',
      });
    }
    await insertNotification(db, {
      userId: row.boarder_id,
      type: 'utility_bill',
      title: `New bill: ${bill.title}`,
      message: collected
        ? `Your share of ₱${amount.toFixed(2)} was recorded as collected on ${collectedOn}.`
        : `Your share is ₱${amount.toFixed(2)}, due ${bill.due_date}.`,
      metadata: { bill_id: bill.id, charge_id: charge?.id ?? null, amount, due_date: bill.due_date },
    });
  }
  await logBillEvent(db, bill.id, actorId, 'published', {
    tenants: rows.map(row => ({
      boarder_id: row.boarder_id,
      included: Boolean(row.included),
      exclusion_reason: row.exclusion_reason,
      amount: centsToPesos(row.amount_cents),
    })),
  });
}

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
        .map(charge => ({ id: charge.id, amountCents: pesosToCents(charge.amount) ?? 0, status: charge.status })),
    });
    const wasIncluded = Boolean(old?.included);
    const action: ShareChange['action'] =
      plan.refundDueCents > 0 && plan.refundDueCents !== summarizeShare(own, old ?? row).refund_due_cents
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
          .prepare("UPDATE payments SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?")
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
          ? `You were removed from this bill. ₱${change.refund_due.toFixed(2)} will be refunded to you.`
          : 'You were removed from this bill and owe nothing on it.'
        : change.refund_due > 0
          ? `Your share changed to ₱${change.after.toFixed(2)}. ₱${change.refund_due.toFixed(2)} will be refunded to you.`
          : `Your share changed from ₱${change.before.toFixed(2)} to ₱${change.after.toFixed(2)}, due ${next.due_date}.`,
      metadata: { bill_id: bill.id, amount: change.after, refund_due: change.refund_due },
    });
  }
  await logBillEvent(db, bill.id, actorId, 'corrected', {
    fields: Object.keys(input).filter(key => key !== 'tenants'),
    changes: changes.filter(change => change.action !== 'none' || change.before !== change.after),
  });
  return changes;
}

/** Stop collection: open shares close, paid history and pending claims stay for review. */
export async function cancelBill(
  db: D1Database,
  bill: UtilityBillRow,
  actorId: number,
  reason: string
): Promise<void> {
  if (bill.status === 'cancelled') {
    throw new UtilityBillError(409, 'This bill is already cancelled', 'cancelled');
  }
  const tenants = await listBillTenants(db, bill.id);
  await db.batch([
    db
      .prepare(
        `
          UPDATE utility_bills
          SET status = 'cancelled', cancel_reason = ?, cancelled_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `
      )
      .bind(reason, bill.id),
    db
      .prepare(
        `
          UPDATE payments SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
          WHERE utility_bill_id = ? AND status IN ('pending', 'overdue')
        `
      )
      .bind(bill.id),
  ]);
  if (bill.status === 'published') {
    for (const tenant of tenants.filter(row => row.included)) {
      await insertNotification(db, {
        userId: tenant.boarder_id,
        type: 'utility_bill',
        title: `Bill cancelled: ${bill.title}`,
        message: `This bill was cancelled${reason ? `: ${reason}` : ''}. Payments already made stay on record.`,
        metadata: { bill_id: bill.id },
      });
    }
  }
  await logBillEvent(db, bill.id, actorId, 'cancelled', { reason });
}

export async function markRefunded(
  db: D1Database,
  bill: UtilityBillRow,
  boarderId: number,
  actorId: number
): Promise<number> {
  const tenant = (await listBillTenants(db, bill.id)).find(row => row.boarder_id === boarderId);
  if (!tenant) {
    throw new UtilityBillError(404, 'Tenant not on this bill', 'not_found');
  }
  const own = (await listShareCharges(db, bill.id)).filter(charge => charge.boarder_id === boarderId);
  const due = summarizeShare(own, tenant).refund_due_cents;
  if (due <= 0) {
    throw new UtilityBillError(409, 'No refund is due to this tenant', 'no_refund_due');
  }
  await db
    .prepare('UPDATE utility_bill_tenants SET refunded_cents = refunded_cents + ? WHERE bill_id = ? AND boarder_id = ?')
    .bind(due, bill.id, boarderId)
    .run();
  await insertNotification(db, {
    userId: boarderId,
    type: 'utility_bill',
    title: `Refund recorded: ${bill.title}`,
    message: `₱${centsToPesos(due).toFixed(2)} was refunded to you on ${manilaToday()}.`,
    metadata: { bill_id: bill.id, amount: centsToPesos(due) },
  });
  await logBillEvent(db, bill.id, actorId, 'refunded', { boarder_id: boarderId, amount: centsToPesos(due) });
  return centsToPesos(due);
}
