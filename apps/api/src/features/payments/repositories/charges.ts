import { and, asc, eq, gt, inArray, isNull, sql, type SQL } from 'drizzle-orm';

import { applications, payments, rooms, type Database } from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { addMonthsClamped, previousDay, roundMoney, toDateOnly } from './helpers';

export interface CreateManualChargeInput {
  applicationId: number;
  boarderId: number;
  landlordId: number;
  roomId: number;
  propertyId: number;
  chargeType: string;
  amount: number;
  dueDate: string;
  description: string;
  createdBy: number;
}

export async function createManualCharge(
  db: Database,
  input: CreateManualChargeInput
): Promise<number> {
  const [row] = await db
    .insert(payments)
    .values({
      boarder_id: input.boarderId,
      landlord_id: input.landlordId,
      room_id: input.roomId,
      property_id: input.propertyId,
      application_id: input.applicationId,
      charge_type: input.chargeType,
      description: input.description,
      amount: roundMoney(input.amount),
      due_date: toDateOnly(input.dueDate),
      status: 'pending',
      created_by: input.createdBy,
    })
    .returning({ id: payments.id });

  return Number(row?.id ?? 0);
}

export interface PropertyBillInput {
  propertyId: number;
  landlordId: number;
  chargeType: 'utility' | 'other';
  name: string;
  notes: string | null;
  amount: number;
  dueDate: string;
  period: string | null;
  roomIds: number[];
  arrangement: 'each' | 'split';
}

export interface PropertyBillResult {
  created: number;
  skipped: number;
  per_boarder: number;
  boarder_ids: number[];
}

export async function createPropertyBill(
  db: Database,
  input: PropertyBillInput
): Promise<PropertyBillResult> {
  const conditions: SQL[] = [
    eq(rooms.property_id, input.propertyId),
    eq(applications.status, 'confirmed'),
    isNull(applications.deleted_at),
    sql`COALESCE(${applications.confirmed_at}, ${applications.created_at}) <= (${input.dueDate} || 'T23:59:59Z')::timestamptz`,
    sql`NOT (
      ${applications.leave_request_status} = 'approved'
      AND ${applications.intended_leave_date} IS NOT NULL
      AND ${applications.intended_leave_date} < ${input.dueDate}
    )`,
  ];

  if (input.roomIds.length > 0) {
    conditions.push(inArray(rooms.id, input.roomIds));
  }

  const rows = await db
    .select({
      application_id: applications.id,
      boarder_id: applications.boarder_id,
      room_id: applications.room_id,
    })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .where(and(...conditions))
    .orderBy(asc(applications.id));

  if (rows.length === 0) {
    return { created: 0, skipped: 0, per_boarder: 0, boarder_ids: [] };
  }

  const perBoarder = roundMoney(
    input.arrangement === 'split' ? input.amount / rows.length : input.amount
  );
  const billKey = `${input.name.trim().toLowerCase()}:${input.dueDate}`;
  const periodStart = input.period ? `${input.period}-01` : null;
  const periodEnd = input.period ? addMonthsClamped(`${input.period}-01`, 1) : null;
  let created = 0;
  const charged: number[] = [];

  for (const row of rows) {
    const inserted = await db
      .insert(payments)
      .values({
        boarder_id: Number(row.boarder_id),
        landlord_id: input.landlordId,
        room_id: Number(row.room_id),
        property_id: input.propertyId,
        application_id: Number(row.application_id),
        charge_type: input.chargeType,
        description: input.name.trim(),
        notes: input.notes,
        amount: perBoarder,
        due_date: input.dueDate,
        period_start: periodStart,
        period_end: periodEnd ? previousDay(periodEnd) : null,
        status: 'pending',
        generation_key: `bill:${Number(row.application_id)}:${billKey}`,
        created_by: input.landlordId,
      })
      .onConflictDoNothing()
      .returning({ id: payments.id });

    if (inserted.length > 0) {
      created += 1;
      charged.push(Number(row.boarder_id));
    }
  }

  return {
    created,
    skipped: rows.length - created,
    per_boarder: perBoarder,
    boarder_ids: charged,
  };
}

export interface UpdateChargeInput {
  amount?: number;
  dueDate?: string;
  description?: string;
}

export async function updateCharge(
  db: Database,
  chargeId: number,
  landlordId: number,
  input: UpdateChargeInput
): Promise<number> {
  const updates: Record<string, unknown> = {
    updated_at: sql`CURRENT_TIMESTAMP`,
  };

  if (input.amount !== undefined) updates.amount = roundMoney(input.amount);
  if (input.dueDate !== undefined) updates.due_date = toDateOnly(input.dueDate);
  if (input.description !== undefined) updates.description = input.description;

  const rows = await db
    .update(payments)
    .set(updates)
    .where(
      and(
        eq(payments.id, chargeId),
        inArray(payments.status, ['pending', 'awaiting_verification', 'overdue']),
        sql`${payments.property_id} IN (
          SELECT p.id FROM properties p
          WHERE p.deleted_at IS NULL AND ${accessiblePropertyCondition(landlordId, 'p')}
        )`
      )
    )
    .returning({ id: payments.id });

  return rows.length;
}

export async function cancelCharge(
  db: Database,
  chargeId: number,
  landlordId: number
): Promise<number> {
  const rows = await db
    .update(payments)
    .set({
      status: 'cancelled',
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(payments.id, chargeId),
        inArray(payments.status, ['pending', 'awaiting_verification', 'overdue']),
        sql`${payments.property_id} IN (
          SELECT p.id FROM properties p
          WHERE p.deleted_at IS NULL AND ${accessiblePropertyCondition(landlordId, 'p')}
        )`
      )
    )
    .returning({ id: payments.id });

  return rows.length;
}

export async function cancelRentAfter(
  db: Database,
  applicationId: number,
  moveOutDate: string
): Promise<number> {
  const rows = await db
    .update(payments)
    .set({
      status: 'cancelled',
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(payments.application_id, applicationId),
        eq(payments.charge_type, 'rent'),
        gt(payments.due_date, toDateOnly(moveOutDate)),
        inArray(payments.status, ['pending', 'overdue']),
        sql`NOT EXISTS (
          SELECT 1 FROM payment_submissions ps
          WHERE ps.payment_id = ${payments.id} AND ps.status = 'pending'
        )`
      )
    )
    .returning({ id: payments.id });

  return rows.length;
}

export interface DepositResolutionInput {
  resolution: 'refund' | 'forfeit' | 'partial';
  amount: number;
  reason: string;
}

export async function resolveDeposit(
  db: Database,
  chargeId: number,
  landlordId: number,
  input: DepositResolutionInput
): Promise<number> {
  const rows = await db
    .update(payments)
    .set({
      deposit_resolution: input.resolution,
      deposit_resolution_amount: roundMoney(input.amount),
      deposit_resolution_reason: input.reason,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(payments.id, chargeId),
        eq(payments.charge_type, 'deposit'),
        isNull(payments.deposit_resolution),
        sql`NOT EXISTS (SELECT 1 FROM deposit_accounts da WHERE da.application_id=${payments.application_id})`,
        sql`${payments.property_id} IN (
          SELECT p.id FROM properties p
          WHERE p.deleted_at IS NULL AND ${accessiblePropertyCondition(landlordId, 'p')}
        )`
      )
    )
    .returning({ id: payments.id });

  return rows.length;
}

export async function setApplicationAdvanceAmount(
  db: Database,
  applicationId: number,
  landlordId: number,
  amount: number
): Promise<number> {
  const rows = await db
    .update(applications)
    .set({
      advance_amount: roundMoney(amount),
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(applications.id, applicationId),
        isNull(applications.deleted_at),
        sql`${applications.room_id} IN (
          SELECT r.id FROM rooms r
          JOIN properties p ON r.property_id = p.id
          WHERE p.deleted_at IS NULL AND ${accessiblePropertyCondition(landlordId, 'p')}
        )`
      )
    )
    .returning({ id: applications.id });

  return rows.length;
}
