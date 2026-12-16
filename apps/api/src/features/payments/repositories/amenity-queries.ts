import { and, asc, desc, eq, getTableColumns, isNull, sql, type SQL } from 'drizzle-orm';

import {
  amenityUsageLogs,
  applications,
  paidAmenities,
  payments,
  properties,
  rooms,
  tenancyAmenities,
  users,
  type Database,
} from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import {
  formatCatalog,
  formatSubscription,
  formatUsageLog,
  AmenityRuleError,
  type ActiveTenancyRow,
  type AmenityUsageLogDto,
  type CatalogRow,
  type PaidAmenityDto,
  type TenancyAmenityDto,
  type TenancyAmenityRow,
  type UsageLogRow,
} from './amenity-types';
import {
  addDays,
  addMonthsClamped,
  dueDateFor,
  manilaToday,
  roundMoney,
  toDateOnly,
} from './helpers';

export function anchorDayForTenancy(
  tenancy: Pick<ActiveTenancyRow, 'next_due_date' | 'created_at'>
): number {
  const dateStr = toDateOnly(tenancy.next_due_date || tenancy.created_at) || manilaToday();
  const day = Number(dateStr.split('-')[2]);

  return Number.isFinite(day) && day >= 1 && day <= 31 ? day : 1;
}

export function nextClampedMonthlyBillDate(anchorDay: number, today: string): string {
  const threshold = addDays(today, 14);
  const [year, month] = today.split('-').map(Number);

  for (let offset = 0; offset <= 2; offset += 1) {
    const candidate = dueDateFor(year, month + offset, anchorDay);

    if (candidate > threshold) {
      return candidate;
    }
  }

  return addMonthsClamped(today, 1, anchorDay);
}

async function activeSlotsUsed(db: Database, paidAmenityId: number): Promise<number> {
  const [row] = await db
    .select({
      used: sql<number>`COALESCE(SUM(${tenancyAmenities.quantity}), 0)`,
    })
    .from(tenancyAmenities)
    .where(
      and(
        eq(tenancyAmenities.paid_amenity_id, paidAmenityId),
        eq(tenancyAmenities.status, 'active')
      )
    );

  return Number(row?.used ?? 0);
}

export async function assertSlotCapacity(
  db: Database,
  paidAmenityId: number,
  maxSlots: number | null,
  requestedQuantity: number
): Promise<void> {
  if (maxSlots === null) {
    return;
  }

  const used = await activeSlotsUsed(db, paidAmenityId);

  if (used + requestedQuantity > maxSlots) {
    throw new AmenityRuleError(
      409,
      'amenity_slots_full',
      'Not enough available slots for this amenity'
    );
  }
}

export async function insertAmenityCharge(
  db: Database,
  input: {
    boarderId: number;
    landlordId: number;
    roomId: number;
    propertyId: number;
    applicationId: number;
    amount: number;
    dueDate: string;
    description: string;
    generationKey?: string | null;
    createdBy: number;
    paidAmenityId: number;
    tenancyAmenityId?: number | null;
    amenityUsageLogId?: number | null;
  }
): Promise<number> {
  const [row] = await db
    .insert(payments)
    .values({
      boarder_id: input.boarderId,
      landlord_id: input.landlordId,
      room_id: input.roomId,
      property_id: input.propertyId,
      application_id: input.applicationId,
      charge_type: 'amenity',
      description: input.description,
      amount: roundMoney(input.amount),
      due_date: toDateOnly(input.dueDate),
      status: 'pending',
      generation_key: input.generationKey ?? null,
      created_by: input.createdBy,
      paid_amenity_id: input.paidAmenityId,
      tenancy_amenity_id: input.tenancyAmenityId ?? null,
      amenity_usage_log_id: input.amenityUsageLogId ?? null,
    })
    .returning({ id: payments.id });

  return Number(row?.id ?? 0);
}

export async function findCatalogItem(db: Database, amenityId: number): Promise<CatalogRow | null> {
  const [row] = await db
    .select({
      ...getTableColumns(paidAmenities),
      active_slots: sql<number>`COALESCE((
        SELECT SUM(ta.quantity)
        FROM tenancy_amenities ta
        WHERE ta.paid_amenity_id = ${paidAmenities.id} AND ta.status = 'active'
      ), 0)`,
    })
    .from(paidAmenities)
    .where(eq(paidAmenities.id, amenityId))
    .limit(1);

  return (row as unknown as CatalogRow) ?? null;
}

export async function findLandlordOwnedProperty(
  db: Database,
  propertyId: number,
  landlordId: number
): Promise<{ id: number; owner_id: number; title: string } | null> {
  const [row] = await db
    .select({
      id: properties.id,
      owner_id: properties.landlord_id,
      title: properties.title,
    })
    .from(properties)
    .where(
      and(
        eq(properties.id, propertyId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  return row ?? null;
}

export async function findConfirmedTenancyByApplication(
  db: Database,
  applicationId: number,
  propertyId?: number
): Promise<ActiveTenancyRow | null> {
  const conditions: SQL[] = [
    eq(applications.id, applicationId),
    eq(applications.status, 'confirmed'),
    isNull(applications.deleted_at),
    isNull(rooms.deleted_at),
    isNull(properties.deleted_at),
  ];

  if (propertyId) {
    conditions.push(eq(properties.id, propertyId));
  }

  const [row] = await db
    .select({
      application_id: applications.id,
      boarder_id: applications.boarder_id,
      landlord_id: properties.landlord_id,
      property_id: properties.id,
      property_title: properties.title,
      room_id: applications.room_id,
      room_title: sql<string>`COALESCE(${rooms.room_number}, ${rooms.title}, 'Room')`,
      boarder_name: sql<string>`TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))`,
      next_due_date: applications.next_due_date,
      created_at: applications.created_at,
    })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .innerJoin(users, eq(applications.boarder_id, users.id))
    .where(and(...conditions))
    .limit(1);

  return (row as unknown as ActiveTenancyRow) ?? null;
}

export async function findConfirmedTenancyForBoarder(
  db: Database,
  boarderId: number
): Promise<ActiveTenancyRow | null> {
  const [row] = await db
    .select({
      application_id: applications.id,
      boarder_id: applications.boarder_id,
      landlord_id: properties.landlord_id,
      property_id: properties.id,
      property_title: properties.title,
      room_id: applications.room_id,
      room_title: sql<string>`COALESCE(${rooms.room_number}, ${rooms.title}, 'Room')`,
      boarder_name: sql<string>`TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))`,
      next_due_date: applications.next_due_date,
      created_at: applications.created_at,
    })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .innerJoin(users, eq(applications.boarder_id, users.id))
    .where(
      and(
        eq(applications.boarder_id, boarderId),
        eq(applications.status, 'confirmed'),
        isNull(applications.deleted_at),
        isNull(rooms.deleted_at),
        isNull(properties.deleted_at)
      )
    )
    .orderBy(desc(applications.created_at))
    .limit(1);

  return (row as unknown as ActiveTenancyRow) ?? null;
}

export async function listCatalogForProperty(
  db: Database,
  propertyId: number,
  activeOnly = false
): Promise<PaidAmenityDto[]> {
  const conditions: SQL[] = [eq(paidAmenities.property_id, propertyId)];

  if (activeOnly) {
    conditions.push(eq(paidAmenities.is_active, true));
  }

  const rows = await db
    .select({
      ...getTableColumns(paidAmenities),
      active_slots: sql<number>`COALESCE((
        SELECT SUM(ta.quantity)
        FROM tenancy_amenities ta
        WHERE ta.paid_amenity_id = ${paidAmenities.id} AND ta.status = 'active'
      ), 0)`,
    })
    .from(paidAmenities)
    .where(and(...conditions))
    .orderBy(desc(paidAmenities.is_active), asc(paidAmenities.name));

  return (rows as unknown as CatalogRow[]).map(formatCatalog);
}

export async function listSubscriptions(
  db: Database,
  whereCondition: SQL
): Promise<TenancyAmenityDto[]> {
  const rows = await db
    .select({
      ...getTableColumns(tenancyAmenities),
      amenity_name: paidAmenities.name,
      amenity_icon: paidAmenities.icon,
      unit_label: paidAmenities.unit_label,
      boarder_name: sql<string>`TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))`,
      room_title: sql<string>`COALESCE(${rooms.room_number}, ${rooms.title}, 'Room')`,
    })
    .from(tenancyAmenities)
    .innerJoin(paidAmenities, eq(tenancyAmenities.paid_amenity_id, paidAmenities.id))
    .innerJoin(users, eq(tenancyAmenities.boarder_id, users.id))
    .innerJoin(rooms, eq(tenancyAmenities.room_id, rooms.id))
    .where(whereCondition)
    .orderBy(desc(tenancyAmenities.created_at), desc(tenancyAmenities.id));

  return (rows as unknown as TenancyAmenityRow[]).map(formatSubscription);
}

export async function listUsageLogs(
  db: Database,
  whereCondition: SQL,
  today: string
): Promise<AmenityUsageLogDto[]> {
  const rows = await db
    .select({
      ...getTableColumns(amenityUsageLogs),
      amenity_name: paidAmenities.name,
      unit_label: paidAmenities.unit_label,
      is_metered: paidAmenities.is_metered,
      boarder_name: sql<string>`TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))`,
      room_title: sql<string>`COALESCE(${rooms.room_number}, ${rooms.title}, 'Room')`,
      payment_stored_status: payments.status,
      payment_due_date: payments.due_date,
      grace_days: properties.late_fee_grace_days,
    })
    .from(amenityUsageLogs)
    .innerJoin(paidAmenities, eq(amenityUsageLogs.paid_amenity_id, paidAmenities.id))
    .innerJoin(applications, eq(amenityUsageLogs.application_id, applications.id))
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(users, eq(amenityUsageLogs.boarder_id, users.id))
    .leftJoin(payments, eq(amenityUsageLogs.payment_id, payments.id))
    .leftJoin(properties, eq(amenityUsageLogs.property_id, properties.id))
    .where(whereCondition)
    .orderBy(desc(amenityUsageLogs.created_at), desc(amenityUsageLogs.id))
    .limit(100);

  return (rows as unknown as UsageLogRow[]).map(row => formatUsageLog(row, today));
}
