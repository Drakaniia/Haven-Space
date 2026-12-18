import { and, eq, inArray, sql } from 'drizzle-orm';
import type { UtilityCollectionMode } from '@haven-space/contracts/payments';

import { payments, properties, utilityBills, utilityBillTenants, type Database } from '../../../db';
import { manilaToday } from './helpers';
import { insertNotification } from './notify';
import { createSubmission, settleCharge } from './submissions';
import { centsToPesos } from './utility-bill-math';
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
  collection_mode: UtilityCollectionMode;
  image_url: string | null;
}

export const OPEN = ['pending', 'awaiting_verification', 'overdue'];

export async function replaceSnapshot(
  db: Database,
  billId: number,
  rows: BillTenantRow[]
): Promise<void> {
  await db.delete(utilityBillTenants).where(eq(utilityBillTenants.bill_id, billId));

  if (rows.length > 0) {
    await db.insert(utilityBillTenants).values(
      rows.map(row => ({
        bill_id: billId,
        boarder_id: row.boarder_id,
        application_id: row.application_id,
        room_id: row.room_id,
        included: Boolean(row.included),
        exclusion_reason: row.exclusion_reason,
        amount_cents: row.amount_cents,
        collected: Boolean(row.collected),
        refunded_cents: row.refunded_cents,
      }))
    );
  }
}

export async function insertShareCharge(
  db: Database,
  bill: UtilityBillRow,
  row: BillTenantRow,
  cents: number,
  description: string,
  actorId: number
): Promise<void> {
  const [prop] = await db
    .select({ landlord_id: properties.landlord_id })
    .from(properties)
    .where(eq(properties.id, bill.property_id))
    .limit(1);

  if (!prop) {
    return;
  }

  await db.insert(payments).values({
    boarder_id: row.boarder_id,
    landlord_id: prop.landlord_id,
    room_id: row.room_id,
    property_id: bill.property_id,
    application_id: row.application_id,
    charge_type: 'utility',
    description,
    amount: centsToPesos(cents),
    due_date: bill.due_date,
    period_start: bill.period_start,
    period_end: bill.period_end,
    status: 'pending',
    created_by: actorId,
    utility_bill_id: bill.id,
  });
}

export async function saveDraft(
  db: Database,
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
  const rows = buildTenantSnapshot(
    eligible,
    choices,
    fields.total_cents,
    fields.allocation_method,
    false
  );
  let id = billId;
  if (id === null) {
    const [inserted] = await db
      .insert(utilityBills)
      .values({
        category: fields.category,
        title: fields.title,
        description: fields.description,
        total_cents: fields.total_cents,
        period_start: fields.period_start,
        period_end: fields.period_end,
        due_date: fields.due_date,
        room_ids: fields.room_ids,
        allocation_method: fields.allocation_method,
        collection_mode: fields.collection_mode,
        image_url: fields.image_url,
        property_id: fields.property_id,
        created_by: actorId,
      })
      .returning({ id: utilityBills.id });
    id = Number(inserted.id);
    await logBillEvent(db, id, actorId, 'created');
  } else {
    await db
      .update(utilityBills)
      .set({
        category: fields.category,
        title: fields.title,
        description: fields.description,
        total_cents: fields.total_cents,
        period_start: fields.period_start,
        period_end: fields.period_end,
        due_date: fields.due_date,
        room_ids: fields.room_ids,
        allocation_method: fields.allocation_method,
        collection_mode: fields.collection_mode,
        image_url: fields.image_url,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(and(eq(utilityBills.id, id), eq(utilityBills.status, 'draft')));
  }
  const targetId = id;
  await db.transaction(async tx => {
    await replaceSnapshot(tx as unknown as Database, targetId, rows);
  });
  return targetId;
}

export async function rebuildSnapshot(
  db: Database,
  bill: UtilityBillRow,
  current: BillTenantRow[],
  choices?: BillTenantInput[]
) {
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
  const rows = buildTenantSnapshot(
    eligible,
    resolved,
    bill.total_cents,
    bill.allocation_method,
    true
  );
  const previous = new Map(current.map(row => [row.boarder_id, row]));
  return rows.map(row => ({
    ...row,
    refunded_cents: previous.get(row.boarder_id)?.refunded_cents ?? 0,
  }));
}

export async function publishBill(
  db: Database,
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

  await db.transaction(async tx => {
    const txDb = tx as unknown as Database;
    await replaceSnapshot(txDb, bill.id, rows);
    for (const row of included) {
      await insertShareCharge(txDb, bill, row, row.amount_cents, bill.title, actorId);
    }
    await tx
      .update(utilityBills)
      .set({
        status: 'published',
        published_at: sql`CURRENT_TIMESTAMP`,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(and(eq(utilityBills.id, bill.id), eq(utilityBills.status, 'draft')));
  });

  const charges = await listShareCharges(db, bill.id);
  for (const row of included) {
    const charge = charges.find(item => item.boarder_id === row.boarder_id);
    const amount = centsToPesos(row.amount_cents);
    const collected = bill.collection_mode !== 'online' && row.collected && charge;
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
      metadata: {
        bill_id: bill.id,
        charge_id: charge?.id ?? null,
        amount,
        due_date: bill.due_date,
      },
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

export async function cancelBill(
  db: Database,
  bill: UtilityBillRow,
  actorId: number,
  reason: string
): Promise<void> {
  if (bill.status === 'cancelled') {
    throw new UtilityBillError(409, 'This bill is already cancelled', 'cancelled');
  }
  const tenants = await listBillTenants(db, bill.id);
  await db.transaction(async tx => {
    await tx
      .update(utilityBills)
      .set({
        status: 'cancelled',
        cancel_reason: reason,
        cancelled_at: sql`CURRENT_TIMESTAMP`,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(eq(utilityBills.id, bill.id));

    await tx
      .update(payments)
      .set({
        status: 'cancelled',
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(
        and(eq(payments.utility_bill_id, bill.id), inArray(payments.status, ['pending', 'overdue']))
      );
  });

  if (bill.status === 'published') {
    for (const tenant of tenants.filter(row => row.included)) {
      await insertNotification(db, {
        userId: tenant.boarder_id,
        type: 'utility_bill',
        title: `Bill cancelled: ${bill.title}`,
        message: `This bill was cancelled${
          reason ? `: ${reason}` : ''
        }. Payments already made stay on record.`,
        metadata: { bill_id: bill.id },
      });
    }
  }
  await logBillEvent(db, bill.id, actorId, 'cancelled', { reason });
}

export async function markRefunded(
  db: Database,
  bill: UtilityBillRow,
  boarderId: number,
  actorId: number
): Promise<number> {
  const tenant = (await listBillTenants(db, bill.id)).find(row => row.boarder_id === boarderId);
  if (!tenant) {
    throw new UtilityBillError(404, 'Tenant not on this bill', 'not_found');
  }
  const own = (await listShareCharges(db, bill.id)).filter(
    charge => charge.boarder_id === boarderId
  );
  const due = summarizeShare(own, tenant).refund_due_cents;
  if (due <= 0) {
    throw new UtilityBillError(409, 'No refund is due to this tenant', 'no_refund_due');
  }
  await db
    .update(utilityBillTenants)
    .set({
      refunded_cents: sql`${utilityBillTenants.refunded_cents} + ${due}`,
    })
    .where(
      and(eq(utilityBillTenants.bill_id, bill.id), eq(utilityBillTenants.boarder_id, boarderId))
    );
  await insertNotification(db, {
    userId: boarderId,
    type: 'utility_bill',
    title: `Refund recorded: ${bill.title}`,
    message: `₱${centsToPesos(due).toFixed(2)} was refunded to you on ${manilaToday()}.`,
    metadata: { bill_id: bill.id, amount: centsToPesos(due) },
  });
  await logBillEvent(db, bill.id, actorId, 'refunded', {
    boarder_id: boarderId,
    amount: centsToPesos(due),
  });
  return centsToPesos(due);
}
