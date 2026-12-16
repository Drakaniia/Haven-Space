import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';

import { applications, payments, properties, rooms, type Database } from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import {
  addMonthsClamped,
  manilaToday,
  monthLabel,
  previousDay,
  roundMoney,
  shortDisplayDate,
  toDateOnly,
} from './helpers';

export interface ReanchorResult {
  next_due_date: string;
  previous_due_date: string | null;
  /** True when a not-yet-due rent row was moved onto the new date. */
  shifted: boolean;
  /** True when a new next-month rent charge was created. */
  created: boolean;
}

export interface NextRentDueCalculation {
  nextDue: string;
  isLate: boolean;
  reasonNote: string | null;
  periodStart: string;
  periodEnd: string;
}

export function computeNextRentDue(input: {
  scheduledDueDate?: string | null;
  paidDate: string;
}): NextRentDueCalculation {
  const paid = toDateOnly(input.paidDate);
  const scheduled = input.scheduledDueDate ? toDateOnly(input.scheduledDueDate) : null;
  const isLate = Boolean(scheduled && paid > scheduled);

  if (isLate && scheduled) {
    const nextDue = addMonthsClamped(scheduled, 1);

    return {
      nextDue,
      isLate: true,
      periodStart: scheduled,
      periodEnd: nextDue,
      reasonNote: `Due date kept on ${shortDisplayDate(
        nextDue
      )} due to late payment on ${shortDisplayDate(paid)} (was due ${shortDisplayDate(
        scheduled
      )}).`,
    };
  }

  const paidNext = addMonthsClamped(paid, 1);

  if (scheduled && paidNext <= scheduled) {
    const nextDue = addMonthsClamped(scheduled, 1);

    return {
      nextDue,
      isLate: false,
      periodStart: scheduled,
      periodEnd: nextDue,
      reasonNote: null,
    };
  }

  return {
    nextDue: paidNext,
    isLate: false,
    periodStart: paid,
    periodEnd: paidNext,
    reasonNote: null,
  };
}

async function writeAnchor(
  db: Database,
  applicationId: number,
  nextDueDate: string
): Promise<number> {
  const rows = await db
    .update(applications)
    .set({
      next_due_date: toDateOnly(nextDueDate),
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.status, 'confirmed'),
        isNull(applications.deleted_at)
      )
    )
    .returning({ id: applications.id });

  return rows.length;
}

export async function setTenancyNextDueDate(
  db: Database,
  landlordId: number,
  applicationId: number,
  nextDueDate: string
): Promise<number> {
  const [allowed] = await db
    .select({ id: applications.id })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .where(
      and(
        eq(applications.id, applicationId),
        isNull(applications.deleted_at),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  if (!allowed) {
    return 0;
  }

  return await writeAnchor(db, applicationId, nextDueDate);
}

export async function shiftPendingRentCharge(
  db: Database,
  applicationId: number,
  newDue: string,
  today: string = manilaToday(),
  options: { periodStart?: string; periodEnd?: string; notes?: string | null } = {}
): Promise<boolean> {
  const target = toDateOnly(newDue);
  const [row] = await db
    .select({
      id: payments.id,
      due_date: payments.due_date,
      generation_key: payments.generation_key,
    })
    .from(payments)
    .where(
      and(
        eq(payments.application_id, applicationId),
        eq(payments.charge_type, 'rent'),
        eq(payments.status, 'pending'),
        isNotNull(payments.generation_key),
        gt(payments.due_date, today)
      )
    )
    .orderBy(asc(payments.due_date), asc(payments.id))
    .limit(1);

  if (!row || toDateOnly(row.due_date) === target) {
    return false;
  }

  const newKey = `rent:${applicationId}:${target}`;
  const [clash] = await db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.generation_key, newKey), ne(payments.id, Number(row.id))))
    .limit(1);

  if (clash) {
    return false;
  }

  const periodStart = options.periodStart ?? target;
  const periodEnd = options.periodEnd ?? previousDay(addMonthsClamped(target, 1));

  await db
    .update(payments)
    .set({
      due_date: target,
      period_start: periodStart,
      period_end: periodEnd,
      description: `Monthly rent — ${monthLabel(target)}`,
      notes:
        options.notes !== undefined && options.notes !== null
          ? options.notes
          : sql`${payments.notes}`,
      generation_key: newKey,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(payments.id, Number(row.id)));

  return true;
}

async function createNextRentCharge(
  db: Database,
  input: {
    applicationId: number;
    dueDate: string;
    periodStart: string;
    periodEnd: string;
    notes: string | null;
  }
): Promise<boolean> {
  const [tenancy] = await db
    .select({
      id: applications.id,
      boarder_id: applications.boarder_id,
      landlord_id: applications.landlord_id,
      room_id: applications.room_id,
      property_id: rooms.property_id,
      room_price: rooms.price,
      leave_request_status: applications.leave_request_status,
      intended_leave_date: applications.intended_leave_date,
    })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .where(
      and(
        eq(applications.id, input.applicationId),
        eq(applications.status, 'confirmed'),
        isNull(applications.deleted_at)
      )
    )
    .limit(1);

  if (!tenancy) {
    return false;
  }

  const leaveDate =
    tenancy.leave_request_status === 'approved' && tenancy.intended_leave_date
      ? toDateOnly(tenancy.intended_leave_date)
      : null;

  if (leaveDate && input.dueDate > leaveDate) {
    return false;
  }

  const rent = roundMoney(Number(tenancy.room_price));

  if (rent <= 0) {
    return false;
  }

  const [existingOpen] = await db
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        eq(payments.application_id, input.applicationId),
        eq(payments.charge_type, 'rent'),
        inArray(payments.status, ['pending', 'awaiting_verification', 'overdue']),
        gte(payments.due_date, input.dueDate)
      )
    )
    .limit(1);

  if (existingOpen) {
    return false;
  }

  const inserted = await db
    .insert(payments)
    .values({
      boarder_id: Number(tenancy.boarder_id),
      landlord_id: Number(tenancy.landlord_id),
      room_id: Number(tenancy.room_id),
      property_id: Number(tenancy.property_id),
      application_id: input.applicationId,
      charge_type: 'rent',
      description: `Monthly rent — ${monthLabel(input.dueDate)}`,
      notes: input.notes,
      amount: rent,
      due_date: input.dueDate,
      period_start: input.periodStart,
      period_end: input.periodEnd,
      status: 'pending',
      generation_key: `rent:${input.applicationId}:${input.dueDate}`,
    })
    .onConflictDoNothing()
    .returning({ id: payments.id });

  return inserted.length > 0;
}

export async function reanchorNextDue(
  db: Database,
  input: {
    applicationId: number;
    anchorDate?: string;
    scheduledDueDate?: string | null;
    nextDueDate?: string | null;
    today?: string;
  }
): Promise<ReanchorResult | null> {
  const today = input.today ?? manilaToday();
  const paidDate = toDateOnly(input.anchorDate ?? today);
  const computed = computeNextRentDue({
    scheduledDueDate: input.scheduledDueDate,
    paidDate,
  });
  const explicit = input.nextDueDate ? toDateOnly(input.nextDueDate) : null;
  const nextDue = explicit ?? computed.nextDue;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDue)) {
    return null;
  }

  const useComputedDetails = !explicit || explicit === computed.nextDue;
  const periodStart = useComputedDetails ? computed.periodStart : paidDate;
  const periodEnd = nextDue;
  const notes = useComputedDetails ? computed.reasonNote : null;

  const [existing] = await db
    .select({ next_due_date: applications.next_due_date })
    .from(applications)
    .where(eq(applications.id, input.applicationId))
    .limit(1);
  const previous = existing?.next_due_date ? toDateOnly(existing.next_due_date) : null;

  await writeAnchor(db, input.applicationId, nextDue);

  const shifted = await shiftPendingRentCharge(db, input.applicationId, nextDue, today, {
    periodStart,
    periodEnd,
    notes,
  });
  const created = shifted
    ? false
    : await createNextRentCharge(db, {
        applicationId: input.applicationId,
        dueDate: nextDue,
        periodStart,
        periodEnd,
        notes,
      });

  return { next_due_date: nextDue, previous_due_date: previous, shifted, created };
}
