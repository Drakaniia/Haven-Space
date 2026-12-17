import type { UtilityCollectionMode } from '@haven-space/contracts/payments';
import { and, asc, desc, eq, getTableColumns, inArray, isNull, sql, type SQL } from 'drizzle-orm';

import {
  applications,
  payments,
  properties,
  rooms,
  users,
  utilityBillEvents,
  utilityBills,
  utilityBillTenants,
  type Database,
} from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { DEFAULT_GRACE_DAYS, effectiveStatus, manilaToday, toDateOnly } from './helpers';
import { centsToPesos, pesosToCents, splitEqually } from './utility-bill-math';

export type UtilityBillStatus = 'draft' | 'published' | 'cancelled';

export interface UtilityBillRow {
  id: number;
  property_id: number;
  property_title?: string;
  category: string;
  title: string;
  description: string | null;
  total_cents: number;
  period_start: string;
  period_end: string;
  due_date: string;
  room_ids: number[] | string;
  allocation_method: 'equal' | 'manual';
  collection_mode: UtilityCollectionMode;
  image_url: string | null;
  status: UtilityBillStatus;
  cancel_reason: string | null;
  created_by: number | null;
  published_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EligibleTenant {
  application_id: number;
  boarder_id: number;
  boarder_name: string;
  room_id: number;
  room_number: string;
  move_in: string;
  move_out: string | null;
  mid_period: boolean;
}

export interface BillTenantInput {
  boarder_id: number;
  included: boolean;
  exclusion_reason: string | null;
  amount?: number;
  collected?: boolean;
}

export interface BillTenantRow {
  boarder_id: number;
  application_id: number;
  room_id: number;
  included: number;
  exclusion_reason: string | null;
  amount_cents: number;
  collected: number;
  refunded_cents: number;
}

export interface ShareChargeRow {
  id: number;
  boarder_id: number;
  amount: number;
  status: string;
  due_date: string;
  paid_date: string | null;
  payment_method: string | null;
}

export class UtilityBillError extends Error {
  constructor(public status: number, message: string, public code = 'invalid_bill') {
    super(message);
  }
}

export function billRoomIds(bill: Pick<UtilityBillRow, 'room_ids'>): number[] {
  try {
    const parsed = typeof bill.room_ids === 'string' ? JSON.parse(bill.room_ids) : bill.room_ids;
    return Array.isArray(parsed) ? parsed.map(Number).filter(id => id > 0) : [];
  } catch {
    return [];
  }
}

export async function listEligibleTenants(
  db: Database,
  propertyId: number,
  roomIds: number[],
  periodStart: string,
  periodEnd: string
): Promise<EligibleTenant[]> {
  const moveInExpr = sql<string>`to_char(COALESCE(${applications.confirmed_at}, ${applications.created_at}) AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
  const conditions: SQL[] = [
    eq(rooms.property_id, propertyId),
    sql`((${applications.status} = 'confirmed' AND ${applications.deleted_at} IS NULL) OR ${applications.status} = 'ended')`,
    sql`${moveInExpr} <= ${periodEnd}`,
  ];

  if (roomIds.length > 0) {
    conditions.push(inArray(rooms.id, roomIds));
  }

  const rows = await db
    .select({
      application_id: applications.id,
      boarder_id: applications.boarder_id,
      room_id: applications.room_id,
      room_number: sql<string>`COALESCE(${rooms.room_number}, ${rooms.title}, '')`,
      boarder_name: sql<string>`TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))`,
      move_in: moveInExpr,
      move_out: sql<string | null>`CASE
        WHEN ${applications.status} = 'ended' THEN to_char(COALESCE(${applications.deleted_at}, ${applications.updated_at}) AT TIME ZONE 'UTC', 'YYYY-MM-DD')
        WHEN ${applications.leave_request_status} = 'approved' THEN ${applications.intended_leave_date}
      END`,
    })
    .from(applications)
    .innerJoin(rooms, eq(rooms.id, applications.room_id))
    .innerJoin(users, eq(users.id, applications.boarder_id))
    .where(and(...conditions))
    .orderBy(desc(applications.id));

  const seen = new Set<number>();
  const tenants: EligibleTenant[] = [];
  for (const row of rows) {
    const moveOut = row.move_out ? toDateOnly(row.move_out) : null;
    if ((moveOut && moveOut < periodStart) || seen.has(Number(row.boarder_id))) {
      continue;
    }
    seen.add(Number(row.boarder_id));
    tenants.push({
      ...row,
      application_id: Number(row.application_id),
      boarder_id: Number(row.boarder_id),
      room_id: Number(row.room_id),
      move_out: moveOut,
      mid_period: row.move_in > periodStart || Boolean(moveOut && moveOut < periodEnd),
    });
  }
  return tenants.sort((a, b) => a.boarder_id - b.boarder_id);
}

export function buildTenantSnapshot(
  eligible: EligibleTenant[],
  choices: BillTenantInput[],
  totalCents: number,
  allocation: 'equal' | 'manual',
  requireComplete: boolean
): BillTenantRow[] {
  const byBoarder = new Map(choices.map(choice => [Number(choice.boarder_id), choice]));
  for (const boarderId of byBoarder.keys()) {
    if (!eligible.some(tenant => tenant.boarder_id === boarderId)) {
      throw new UtilityBillError(422, `Tenant ${boarderId} is not in this bill's scope`);
    }
  }
  const rows = eligible.map(tenant => {
    const choice = byBoarder.get(tenant.boarder_id);
    const included = choice ? Boolean(choice.included) : true;
    const reason = choice?.exclusion_reason?.trim() || null;
    if (requireComplete && !included && !reason) {
      throw new UtilityBillError(422, `Give a reason for excluding ${tenant.boarder_name}`);
    }
    return {
      boarder_id: tenant.boarder_id,
      application_id: tenant.application_id,
      room_id: tenant.room_id,
      included: included ? 1 : 0,
      exclusion_reason: included ? null : reason,
      amount_cents: 0,
      collected: included && choice?.collected ? 1 : 0,
      refunded_cents: 0,
      manual: choice?.amount,
    };
  });
  const included = rows.filter(row => row.included);
  if (requireComplete && included.length === 0) {
    throw new UtilityBillError(422, 'Include at least one tenant');
  }
  if (allocation === 'equal') {
    splitEqually(totalCents, included.length).forEach((cents, index) => {
      included[index].amount_cents = cents;
    });
  } else {
    let sum = 0;
    for (const row of included) {
      const cents = pesosToCents(row.manual ?? 0);
      if (cents === null) {
        throw new UtilityBillError(422, 'Each share must be a valid amount');
      }
      row.amount_cents = cents;
      sum += cents;
    }
    if (requireComplete && sum !== totalCents) {
      throw new UtilityBillError(
        422,
        `Shares add up to ₱${centsToPesos(sum).toFixed(2)} but the bill is ₱${centsToPesos(
          totalCents
        ).toFixed(2)}`,
        'allocation_mismatch'
      );
    }
  }
  return rows.map(({ manual: _manual, ...row }) => row);
}

export async function findBillForLandlord(
  db: Database,
  billId: number,
  landlordId: number
): Promise<UtilityBillRow | null> {
  const [row] = await db
    .select({
      ...getTableColumns(utilityBills),
      property_title: properties.title,
    })
    .from(utilityBills)
    .innerJoin(properties, eq(properties.id, utilityBills.property_id))
    .where(
      and(
        eq(utilityBills.id, billId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  return (row as unknown as UtilityBillRow) ?? null;
}

export async function listBillTenants(db: Database, billId: number): Promise<BillTenantRow[]> {
  const rows = await db
    .select()
    .from(utilityBillTenants)
    .where(eq(utilityBillTenants.bill_id, billId))
    .orderBy(asc(utilityBillTenants.boarder_id));

  return rows.map(row => ({
    boarder_id: Number(row.boarder_id),
    application_id: Number(row.application_id),
    room_id: Number(row.room_id),
    included: row.included ? 1 : 0,
    exclusion_reason: row.exclusion_reason ?? null,
    amount_cents: Number(row.amount_cents),
    collected: row.collected ? 1 : 0,
    refunded_cents: Number(row.refunded_cents),
  }));
}

export async function listShareCharges(db: Database, billId: number): Promise<ShareChargeRow[]> {
  const rows = await db
    .select({
      id: payments.id,
      boarder_id: payments.boarder_id,
      amount: payments.amount,
      status: payments.status,
      due_date: payments.due_date,
      paid_date: payments.paid_date,
      payment_method: payments.payment_method,
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
    })
    .from(payments)
    .innerJoin(properties, eq(properties.id, payments.property_id))
    .where(eq(payments.utility_bill_id, billId))
    .orderBy(asc(payments.id));

  const today = manilaToday();
  return rows.map(({ grace_days, ...row }) => ({
    ...row,
    id: Number(row.id),
    boarder_id: Number(row.boarder_id),
    amount: Number(row.amount),
    status: effectiveStatus(row.status, toDateOnly(row.due_date), Number(grace_days), today),
  }));
}

export type ShareStatus = 'paid' | 'pending_verification' | 'overdue' | 'unpaid' | 'cancelled';

export function summarizeShare(charges: ShareChargeRow[], tenant: BillTenantRow) {
  const paidCents = charges
    .filter(charge => charge.status === 'paid')
    .reduce((sum, charge) => sum + (pesosToCents(charge.amount) ?? 0), 0);
  const open = charges.filter(charge =>
    ['pending', 'awaiting_verification', 'overdue'].includes(charge.status)
  );
  const status: ShareStatus = !tenant.included
    ? 'cancelled'
    : open.some(charge => charge.status === 'awaiting_verification')
    ? 'pending_verification'
    : open.some(charge => charge.status === 'overdue')
    ? 'overdue'
    : open.length > 0
    ? 'unpaid'
    : paidCents > 0 || tenant.amount_cents === 0
    ? 'paid'
    : 'cancelled';
  return {
    status,
    paid_cents: paidCents,
    outstanding_cents: open.reduce((sum, charge) => sum + (pesosToCents(charge.amount) ?? 0), 0),
    refund_due_cents: Math.max(0, paidCents - tenant.refunded_cents - tenant.amount_cents),
    open_charge_id: open[0]?.id ?? null,
  };
}

export async function logBillEvent(
  db: Database,
  billId: number,
  actorId: number,
  action: string,
  details: unknown = {}
): Promise<void> {
  await db.insert(utilityBillEvents).values({
    bill_id: billId,
    actor_id: actorId,
    action,
    details: details ?? {},
  });
}
