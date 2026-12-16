import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notInArray,
  sql,
} from 'drizzle-orm';

import {
  applications,
  paidAmenities,
  payments,
  properties,
  tenancyAmenities,
  users,
  type Database,
} from '../../../db';
import {
  DEFAULT_GRACE_DAYS,
  addDays,
  addMonthsClamped,
  lateFeeFor,
  manilaToday,
  roundMoney,
  toDateOnly,
} from './helpers';
import { insertNotification } from './notify';

export interface BillingRunResult {
  today: string;
  ran_at: string;
  schedules_extended: number;
  amenities_billed: number;
  marked_overdue: number;
  late_fees_applied: number;
  overdue_notices: number;
}

async function markOverdue(db: Database, today: string): Promise<number> {
  const rows = await db
    .select({
      id: payments.id,
      due_date: payments.due_date,
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
    })
    .from(payments)
    .leftJoin(properties, eq(payments.property_id, properties.id))
    .where(
      and(
        inArray(payments.status, ['pending', 'awaiting_verification']),
        lte(payments.due_date, today)
      )
    );

  let count = 0;

  for (const row of rows) {
    const dueDate = toDateOnly(row.due_date);
    const grace = Number(row.grace_days ?? DEFAULT_GRACE_DAYS);

    if (today <= addDays(dueDate, grace)) {
      continue;
    }

    await db
      .update(payments)
      .set({
        status: 'overdue',
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(eq(payments.id, Number(row.id)));
    count += 1;
  }

  return count;
}

async function cycleBase(
  db: Database,
  row: {
    id: number;
    application_id: number | null;
    charge_type: string | null;
    amount: number | string;
    period_start: string | null;
    period_end: string | null;
  }
): Promise<number> {
  const amount = roundMoney(Number(row.amount ?? 0));

  if (String(row.charge_type) !== 'rent' || !row.period_start || !row.period_end) {
    return amount;
  }

  const [extra] = await db
    .select({
      total: sql<number>`COALESCE(SUM(${payments.amount}), 0)`,
    })
    .from(payments)
    .where(
      and(
        eq(payments.application_id, Number(row.application_id ?? 0)),
        ne(payments.id, Number(row.id)),
        ne(payments.charge_type, 'late_fee'),
        inArray(payments.status, ['pending', 'awaiting_verification', 'overdue']),
        gte(payments.due_date, toDateOnly(row.period_start)),
        lte(payments.due_date, toDateOnly(row.period_end))
      )
    );

  return roundMoney(amount + Number(extra?.total ?? 0));
}

async function applyLateFees(db: Database, today: string): Promise<number> {
  const rows = await db
    .select({
      id: payments.id,
      boarder_id: payments.boarder_id,
      landlord_id: payments.landlord_id,
      room_id: payments.room_id,
      property_id: payments.property_id,
      application_id: payments.application_id,
      charge_type: payments.charge_type,
      description: payments.description,
      due_date: payments.due_date,
      amount: payments.amount,
      period_start: payments.period_start,
      period_end: payments.period_end,
      late_fee_enabled: sql<boolean>`COALESCE(${properties.late_fee_enabled}, true)`,
      late_fee_amount: sql<number>`COALESCE(${properties.late_fee_amount}, 0)`,
      late_fee_type: sql<string>`COALESCE(${properties.late_fee_type}, 'fixed')`,
      late_fee_percent: sql<number>`COALESCE(${properties.late_fee_percent}, 0)`,
    })
    .from(payments)
    .leftJoin(properties, eq(payments.property_id, properties.id))
    .where(
      and(
        eq(payments.status, 'overdue'),
        notInArray(payments.charge_type, ['late_fee', 'amenity']),
        isNull(payments.utility_bill_id)
      )
    );

  let count = 0;

  for (const row of rows) {
    const base = await cycleBase(db, row);
    const amount = lateFeeFor({
      enabled: Boolean(row.late_fee_enabled ?? true),
      type: String(row.late_fee_type ?? 'fixed'),
      amount: Number(row.late_fee_amount ?? 0),
      percent: Number(row.late_fee_percent ?? 0),
      base,
    });

    if (amount <= 0) {
      continue;
    }

    const inserted = await db
      .insert(payments)
      .values({
        boarder_id: Number(row.boarder_id),
        landlord_id: Number(row.landlord_id),
        room_id: Number(row.room_id),
        property_id: Number(row.property_id),
        application_id:
          row.application_id === null || row.application_id === undefined
            ? null
            : Number(row.application_id),
        charge_type: 'late_fee',
        description: `Late fee — ${String(row.charge_type ?? 'rent').replaceAll(
          '_',
          ' '
        )} due ${toDateOnly(row.due_date)}`,
        amount,
        due_date: today,
        status: 'pending',
        generation_key: `late_fee:${Number(row.id)}`,
      })
      .onConflictDoNothing()
      .returning({ id: payments.id });

    if (inserted.length > 0) {
      count += 1;
    }
  }

  return count;
}

async function emitLandlordOverdueNotices(db: Database, today: string): Promise<number> {
  const rows = await db
    .select({
      id: payments.id,
      boarder_id: payments.boarder_id,
      landlord_id: payments.landlord_id,
      amount: payments.amount,
      late_fee: payments.late_fee,
      due_date: payments.due_date,
      charge_type: payments.charge_type,
      description: payments.description,
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
      boarder_name: sql<string>`TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))`,
    })
    .from(payments)
    .leftJoin(properties, eq(payments.property_id, properties.id))
    .leftJoin(users, eq(payments.boarder_id, users.id))
    .where(and(eq(payments.status, 'overdue'), isNull(payments.overdue_notified_at)));

  let count = 0;

  for (const row of rows) {
    const dueDate = toDateOnly(row.due_date);
    const grace = Number(row.grace_days ?? DEFAULT_GRACE_DAYS);

    if (today <= addDays(dueDate, grace)) {
      continue;
    }

    const total = roundMoney(Number(row.amount ?? 0) + Number(row.late_fee ?? 0));
    const label = row.description || String(row.charge_type ?? 'rent').replaceAll('_', ' ');

    await insertNotification(db, {
      userId: Number(row.landlord_id),
      type: 'payment_overdue_landlord',
      title: 'A boarder payment is overdue',
      message: `${
        row.boarder_name || 'A boarder'
      }'s ${label} (₱${total.toLocaleString()}) was due ${dueDate} and is past its grace period.`,
      metadata: {
        charge_id: Number(row.id),
        boarder_id: Number(row.boarder_id),
        amount: total,
        due_date: dueDate,
      },
    });

    await db
      .update(payments)
      .set({
        overdue_notified_at: sql`CURRENT_TIMESTAMP`,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(eq(payments.id, Number(row.id)));
    count += 1;
  }

  return count;
}

async function generateAmenityRenewals(db: Database, today: string): Promise<number> {
  const horizon = addDays(today, 3);
  const rows = await db
    .select({
      id: tenancyAmenities.id,
      paid_amenity_id: tenancyAmenities.paid_amenity_id,
      application_id: tenancyAmenities.application_id,
      property_id: tenancyAmenities.property_id,
      boarder_id: tenancyAmenities.boarder_id,
      room_id: tenancyAmenities.room_id,
      landlord_id: properties.landlord_id,
      amenity_name: paidAmenities.name,
      quantity: tenancyAmenities.quantity,
      unit_price_snapshot: tenancyAmenities.unit_price_snapshot,
      anchor_day: tenancyAmenities.anchor_day,
      next_bill_date: tenancyAmenities.next_bill_date,
    })
    .from(tenancyAmenities)
    .innerJoin(applications, eq(tenancyAmenities.application_id, applications.id))
    .innerJoin(paidAmenities, eq(tenancyAmenities.paid_amenity_id, paidAmenities.id))
    .innerJoin(properties, eq(tenancyAmenities.property_id, properties.id))
    .where(
      and(
        eq(tenancyAmenities.status, 'active'),
        eq(tenancyAmenities.billing_model_snapshot, 'monthly'),
        gt(tenancyAmenities.unit_price_snapshot, 0),
        isNotNull(tenancyAmenities.next_bill_date),
        lte(tenancyAmenities.next_bill_date, horizon),
        eq(applications.status, 'confirmed'),
        isNull(applications.deleted_at)
      )
    );

  let count = 0;

  for (const row of rows) {
    const dueDate = toDateOnly(row.next_bill_date);
    const amount = roundMoney(Number(row.unit_price_snapshot) * Number(row.quantity));

    if (!dueDate || amount <= 0) {
      continue;
    }

    const qtySuffix = Number(row.quantity) > 1 ? ` (×${row.quantity})` : '';
    const description = `${row.amenity_name}${qtySuffix}`;
    const generationKey = `amenity:${row.id}:${dueDate}`;

    const inserted = await db
      .insert(payments)
      .values({
        boarder_id: Number(row.boarder_id),
        landlord_id: Number(row.landlord_id),
        room_id: Number(row.room_id),
        property_id: Number(row.property_id),
        application_id: Number(row.application_id),
        charge_type: 'amenity',
        description,
        amount,
        due_date: dueDate,
        status: 'pending',
        generation_key: generationKey,
        paid_amenity_id: Number(row.paid_amenity_id),
        tenancy_amenity_id: Number(row.id),
      })
      .onConflictDoNothing()
      .returning({ id: payments.id });

    const anchorDay = Number(row.anchor_day ?? dueDate.split('-')[2]) || 1;
    const nextBill = addMonthsClamped(dueDate, 1, anchorDay);

    await db
      .update(tenancyAmenities)
      .set({
        next_bill_date: nextBill,
        last_billed_date: dueDate,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(eq(tenancyAmenities.id, Number(row.id)));

    if (inserted.length > 0) {
      await insertNotification(db, {
        userId: Number(row.boarder_id),
        type: 'bill_added',
        title: `Amenity renewal: ${row.amenity_name}`,
        message: `${description} of ₱${amount.toLocaleString()} is due ${dueDate}.`,
        metadata: {
          tenancy_amenity_id: Number(row.id),
          due_date: dueDate,
          amount,
        },
      });
      count += 1;
    }
  }

  return count;
}

export async function runBillingJob(
  db: Database,
  now: Date = new Date()
): Promise<BillingRunResult> {
  const today = manilaToday(now);

  const schedulesExtended = 0;
  const amenitiesBilled = await generateAmenityRenewals(db, today);
  const markedOverdue = await markOverdue(db, today);
  const lateFeesApplied = await applyLateFees(db, today);
  const overdueNotices = await emitLandlordOverdueNotices(db, today);

  return {
    today,
    ran_at: now.toISOString(),
    schedules_extended: schedulesExtended,
    amenities_billed: amenitiesBilled,
    marked_overdue: markedOverdue,
    late_fees_applied: lateFeesApplied,
    overdue_notices: overdueNotices,
  };
}
