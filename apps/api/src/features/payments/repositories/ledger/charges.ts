import type { UtilityCollectionMode } from '@haven-space/contracts/payments';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNull,
  like,
  sql,
  type SQL,
} from 'drizzle-orm';

import {
  payments,
  paymentSubmissions,
  properties,
  rooms,
  users,
  utilityBills,
  type Database,
} from '../../../../db';
import { accessiblePropertyCondition } from '../../../property-access/repositories';
import { DEFAULT_GRACE_DAYS, manilaToday } from '../helpers';
import {
  formatCharge,
  formatSubmission,
  type ChargeDto,
  type ChargeRow,
  type SubmissionDto,
  type SubmissionRow,
} from '../types';

export interface LedgerFilters {
  status?: string;
  month?: string;
  boarderId?: number;
  propertyId?: number;
  limit?: number;
}

function applyFilters(conditions: SQL[], filters: LedgerFilters): void {
  if (filters.month && /^\d{4}-\d{2}$/.test(filters.month)) {
    conditions.push(like(payments.due_date, `${filters.month}%`));
  }

  if (filters.boarderId) {
    conditions.push(eq(payments.boarder_id, filters.boarderId));
  }

  if (filters.propertyId) {
    conditions.push(eq(payments.property_id, filters.propertyId));
  }
}

export async function listSubmissionsForCharges(
  db: Database,
  chargeIds: number[]
): Promise<Map<number, SubmissionDto[]>> {
  const grouped = new Map<number, SubmissionDto[]>();

  if (chargeIds.length === 0) {
    return grouped;
  }

  const rows = await db
    .select({
      ...getTableColumns(paymentSubmissions),
      submitted_by_name: sql<string>`TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))`,
    })
    .from(paymentSubmissions)
    .leftJoin(users, eq(paymentSubmissions.submitted_by, users.id))
    .where(inArray(paymentSubmissions.payment_id, chargeIds))
    .orderBy(asc(paymentSubmissions.created_at), asc(paymentSubmissions.id));

  for (const row of rows as unknown as SubmissionRow[]) {
    const paymentId = Number(row.payment_id);
    const list = grouped.get(paymentId) ?? [];
    list.push(formatSubmission(row));
    grouped.set(paymentId, list);
  }

  return grouped;
}

async function toCharges(db: Database, rows: ChargeRow[], today: string): Promise<ChargeDto[]> {
  const ids = rows.map(row => Number(row.id));
  const submissions = await listSubmissionsForCharges(db, ids);

  return rows.map(row => formatCharge(row, today, submissions.get(Number(row.id)) ?? []));
}

function filterByComputedStatus(charges: ChargeDto[], status: string | undefined): ChargeDto[] {
  return status ? charges.filter(charge => charge.status === status) : charges;
}

export async function listChargesForBoarder(
  db: Database,
  boarderId: number,
  filters: LedgerFilters = {},
  today: string = manilaToday()
): Promise<ChargeDto[]> {
  const conditions: SQL[] = [eq(payments.boarder_id, boarderId)];
  applyFilters(conditions, filters);

  const rows = await db
    .select({
      ...getTableColumns(payments),
      property_title: properties.title,
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
      late_fee_amount: sql<number>`COALESCE(${properties.late_fee_amount}, 0)`,
      room_title: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
    })
    .from(payments)
    .leftJoin(properties, eq(payments.property_id, properties.id))
    .leftJoin(rooms, eq(payments.room_id, rooms.id))
    .where(and(...conditions))
    .orderBy(desc(payments.due_date), desc(payments.id));

  const charges = await toCharges(db, rows as unknown as ChargeRow[], today);

  return filterByComputedStatus(charges, filters.status);
}

export async function listChargesForLandlord(
  db: Database,
  landlordId: number,
  filters: LedgerFilters = {},
  today: string = manilaToday()
): Promise<ChargeDto[]> {
  const conditions: SQL[] = [
    isNull(properties.deleted_at),
    accessiblePropertyCondition(landlordId),
  ];
  applyFilters(conditions, filters);

  const rows = await db
    .select({
      ...getTableColumns(payments),
      property_title: properties.title,
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
      late_fee_amount: sql<number>`COALESCE(${properties.late_fee_amount}, 0)`,
      room_title: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
      boarder_first_name: users.first_name,
      boarder_last_name: users.last_name,
      boarder_email: users.email,
    })
    .from(payments)
    .innerJoin(properties, eq(payments.property_id, properties.id))
    .leftJoin(rooms, eq(payments.room_id, rooms.id))
    .leftJoin(users, eq(payments.boarder_id, users.id))
    .where(and(...conditions))
    .orderBy(asc(payments.due_date), asc(payments.id));

  const charges = await toCharges(db, rows as unknown as ChargeRow[], today);

  return filterByComputedStatus(charges, filters.status);
}

export function listChargesForProperty(
  db: Database,
  propertyId: number,
  landlordId: number,
  filters: LedgerFilters = {},
  today: string = manilaToday()
): Promise<ChargeDto[]> {
  return listChargesForLandlord(db, landlordId, { ...filters, propertyId }, today);
}

export async function findChargeForBoarder(
  db: Database,
  chargeId: number,
  boarderId: number,
  today: string = manilaToday()
): Promise<(ChargeDto & { collection_mode: UtilityCollectionMode }) | null> {
  const [row] = await db
    .select({
      ...getTableColumns(payments),
      collection_mode: utilityBills.collection_mode,
      property_title: properties.title,
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
      late_fee_amount: sql<number>`COALESCE(${properties.late_fee_amount}, 0)`,
      room_title: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
    })
    .from(payments)
    .leftJoin(properties, eq(payments.property_id, properties.id))
    .leftJoin(rooms, eq(payments.room_id, rooms.id))
    .leftJoin(utilityBills, eq(payments.utility_bill_id, utilityBills.id))
    .where(and(eq(payments.id, chargeId), eq(payments.boarder_id, boarderId)))
    .limit(1);

  if (!row) {
    return null;
  }

  const [charge] = await toCharges(db, [row as unknown as ChargeRow], today);

  // Only utility bills restrict how a tenant pays; rent and other charges take any method.
  return charge
    ? { ...charge, collection_mode: (row.collection_mode ?? 'both') as UtilityCollectionMode }
    : null;
}

export async function findChargeForLandlord(
  db: Database,
  chargeId: number,
  landlordId: number,
  today: string = manilaToday()
): Promise<ChargeDto | null> {
  const [row] = await db
    .select({
      ...getTableColumns(payments),
      property_title: properties.title,
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
      late_fee_amount: sql<number>`COALESCE(${properties.late_fee_amount}, 0)`,
      room_title: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
      boarder_first_name: users.first_name,
      boarder_last_name: users.last_name,
      boarder_email: users.email,
    })
    .from(payments)
    .innerJoin(properties, eq(payments.property_id, properties.id))
    .leftJoin(rooms, eq(payments.room_id, rooms.id))
    .leftJoin(users, eq(payments.boarder_id, users.id))
    .where(
      and(
        eq(payments.id, chargeId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  if (!row) {
    return null;
  }

  const [charge] = await toCharges(db, [row as unknown as ChargeRow], today);

  return charge ?? null;
}

export async function listOpenChargesForApplication(
  db: Database,
  applicationId: number
): Promise<ChargeRow[]> {
  const rows = await db
    .select({
      ...getTableColumns(payments),
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
      late_fee_amount: sql<number>`COALESCE(${properties.late_fee_amount}, 0)`,
    })
    .from(payments)
    .leftJoin(properties, eq(payments.property_id, properties.id))
    .where(
      and(
        eq(payments.application_id, applicationId),
        inArray(payments.status, ['pending', 'awaiting_verification', 'overdue'])
      )
    )
    .orderBy(asc(payments.due_date), asc(payments.id));

  return rows as unknown as ChargeRow[];
}
