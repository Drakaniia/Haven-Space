import { and, eq, isNull, sql } from 'drizzle-orm';

import {
  depositAccounts,
  applications,
  payments,
  properties,
  rooms,
  type Database,
} from '../../../db';
import {
  DEFAULT_HORIZON_MONTHS,
  addMonthsClamped,
  monthLabel,
  nextDueAfter,
  parseAdvanceAmount,
  roundMoney,
  toDateOnly,
} from './helpers';

export interface ScheduleInputRow {
  application_id: number;
  boarder_id: number;
  landlord_id: number;
  room_id: number;
  property_id: number;
  room_price: number | string;
  room_deposit: number | string;
  property_advance: string | null;
  advance_amount: number | string;
  start_date: string;
}

export interface ScheduleResult {
  created: number;
  first_due_date: string | null;
}

interface InsertChargeInput {
  applicationId: number;
  boarderId: number;
  landlordId: number;
  roomId: number;
  propertyId: number;
  chargeType: string;
  amount: number;
  dueDate: string;
  description: string;
  generationKey: string;
  periodStart?: string | null;
  periodEnd?: string | null;
  createdBy?: number | null;
}

async function insertCharge(db: Database, input: InsertChargeInput): Promise<number> {
  const inserted = await db
    .insert(payments)
    .values({
      boarder_id: input.boarderId,
      landlord_id: input.landlordId,
      room_id: input.roomId,
      property_id: input.propertyId,
      application_id: input.applicationId,
      charge_type: input.chargeType,
      description: input.description,
      amount: input.amount,
      due_date: input.dueDate,
      period_start: input.periodStart ?? null,
      period_end: input.periodEnd ?? null,
      status: 'pending',
      generation_key: input.generationKey,
      created_by: input.createdBy ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: payments.id });

  return inserted.length;
}

export async function findScheduleInput(
  db: Database,
  applicationId: number
): Promise<ScheduleInputRow | null> {
  const [row] = await db
    .select({
      application_id: applications.id,
      boarder_id: applications.boarder_id,
      landlord_id: applications.landlord_id,
      room_id: applications.room_id,
      property_id: rooms.property_id,
      room_price: rooms.price,
      room_deposit: sql<number>`COALESCE((${depositAccounts.policy_snapshot}->>'security_deposit_cents')::numeric/100,${rooms.deposit})`,
      property_advance: sql<
        string | null
      >`CASE WHEN ${depositAccounts.policy_version}>0 THEN NULL ELSE ${properties.advance} END`,
      advance_amount: sql<number>`COALESCE((${depositAccounts.policy_snapshot}->>'advance_rent_cents')::numeric/100,${applications.advance_amount}, 0)`,
      start_date: sql<string>`COALESCE(${applications.confirmed_at}, ${applications.created_at})`,
    })
    .from(applications)
    .leftJoin(depositAccounts, eq(depositAccounts.application_id, applications.id))
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.status, 'confirmed'),
        isNull(applications.deleted_at)
      )
    )
    .limit(1);

  return (row as ScheduleInputRow | undefined) ?? null;
}

export async function generateScheduleForApplication(
  db: Database,
  applicationId: number,
  options: { horizonMonths?: number } = {}
): Promise<ScheduleResult> {
  const horizonMonths = Math.max(options.horizonMonths ?? DEFAULT_HORIZON_MONTHS, 1);
  const input = await findScheduleInput(db, applicationId);

  if (!input) {
    return { created: 0, first_due_date: null };
  }

  const anchor = toDateOnly(input.start_date);
  const dueDay = Number(anchor.slice(8, 10));
  const firstDue = nextDueAfter(anchor, dueDay);
  const base = {
    applicationId: Number(input.application_id),
    boarderId: Number(input.boarder_id),
    landlordId: Number(input.landlord_id),
    roomId: Number(input.room_id),
    propertyId: Number(input.property_id),
  };

  let created = 0;

  const deposit = roundMoney(Number(input.room_deposit));
  if (deposit > 0) {
    created += await insertCharge(db, {
      ...base,
      chargeType: 'deposit',
      amount: deposit,
      dueDate: anchor,
      description: 'Security deposit',
      generationKey: `deposit:${base.applicationId}`,
    });
  }

  const rent = roundMoney(Number(input.room_price));
  const explicitAdvance = roundMoney(Number(input.advance_amount));
  const advance =
    explicitAdvance > 0 ? explicitAdvance : parseAdvanceAmount(input.property_advance, rent);

  if (advance > 0) {
    created += await insertCharge(db, {
      ...base,
      chargeType: 'advance',
      periodStart: anchor,
      periodEnd: firstDue,
      amount: advance,
      dueDate: anchor,
      description: 'Advance payment',
      generationKey: `advance:${base.applicationId}`,
    });
  }

  if (rent > 0) {
    created += await insertRentMonths(db, {
      anchor,
      dueDay,
      firstDue,
      months: horizonMonths,
      amount: rent,
      base,
    });

    await db
      .update(applications)
      .set({
        next_due_date: sql`COALESCE(${applications.next_due_date}, ${firstDue})`,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(
        and(
          eq(applications.id, base.applicationId),
          eq(applications.status, 'confirmed'),
          isNull(applications.deleted_at)
        )
      );
  }

  return { created, first_due_date: firstDue };
}

async function insertRentMonths(
  db: Database,
  data: {
    anchor: string;
    dueDay: number;
    firstDue: string;
    months: number;
    amount: number;
    base: {
      applicationId: number;
      boarderId: number;
      landlordId: number;
      roomId: number;
      propertyId: number;
    };
  }
): Promise<number> {
  let created = 0;

  for (let index = 0; index < data.months; index += 1) {
    const dueDate =
      index === 0 ? data.firstDue : addMonthsClamped(data.firstDue, index, data.dueDay);
    const periodStart =
      index === 0 ? data.anchor : addMonthsClamped(data.firstDue, index - 1, data.dueDay);

    created += await insertCharge(db, {
      ...data.base,
      chargeType: 'rent',
      amount: data.amount,
      dueDate,
      description: `Monthly rent — ${monthLabel(dueDate)}`,
      periodStart,
      periodEnd: dueDate,
      generationKey: `rent:${data.base.applicationId}:${dueDate}`,
    });
  }

  return created;
}
