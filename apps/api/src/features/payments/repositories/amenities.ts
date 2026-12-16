import { and, desc, eq, inArray, isNull, ne, notExists, sql } from 'drizzle-orm';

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
import type { AmenityBillingModel } from '@haven-space/contracts/payments';
import {
  findCatalogItem,
  findConfirmedTenancyForBoarder,
  findLandlordOwnedProperty,
  listCatalogForProperty,
  listSubscriptions,
  listUsageLogs,
} from './amenity-queries';
import { formatCatalog, type CreatePaidAmenityInput, type PaidAmenityDto } from './amenity-types';
import { effectiveStatus, manilaToday, roundMoney, toDateOnly } from './helpers';

export async function listLandlordPropertyAmenities(
  db: Database,
  propertyId: number,
  landlordId: number
) {
  const property = await findLandlordOwnedProperty(db, propertyId, landlordId);

  if (!property) {
    return null;
  }

  const today = manilaToday();
  const monthPrefix = today.slice(0, 7);
  const roomTitleExpr = sql<string>`COALESCE(${rooms.room_number}, ${rooms.title}, 'Room')`;
  const boarderNameExpr = sql<string>`TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))`;

  const [catalog, subscriptions, usageLogs, boarderRows, monthTotalsRows] = await Promise.all([
    listCatalogForProperty(db, propertyId, false),
    listSubscriptions(db, eq(tenancyAmenities.property_id, propertyId)),
    listUsageLogs(db, eq(amenityUsageLogs.property_id, propertyId), today),
    db
      .select({
        application_id: applications.id,
        boarder_id: applications.boarder_id,
        boarder_name: boarderNameExpr,
        room_id: applications.room_id,
        room_title: roomTitleExpr,
      })
      .from(applications)
      .innerJoin(rooms, eq(applications.room_id, rooms.id))
      .innerJoin(users, eq(applications.boarder_id, users.id))
      .where(
        and(
          eq(rooms.property_id, propertyId),
          eq(applications.status, 'confirmed'),
          isNull(applications.deleted_at),
          isNull(users.deleted_at)
        )
      )
      .orderBy(roomTitleExpr, boarderNameExpr),
    db
      .select({
        billed: sql<number>`COALESCE(SUM(${payments.amount}), 0)`,
        collected: sql<number>`COALESCE(SUM(CASE WHEN ${payments.status} = 'paid' THEN ${payments.amount} ELSE 0 END), 0)`,
      })
      .from(payments)
      .where(
        and(
          eq(payments.property_id, propertyId),
          eq(payments.charge_type, 'amenity'),
          ne(payments.status, 'cancelled'),
          sql`substr(${payments.due_date}, 1, 7) = ${monthPrefix}`
        )
      ),
  ]);

  const monthTotals = monthTotalsRows[0];
  const activeSubscriptions = subscriptions.filter(s => s.status === 'active');
  const pendingSubscriptions = subscriptions.filter(s => s.status === 'pending_approval');
  const pendingUsage = usageLogs.filter(u => u.status === 'pending_approval');
  const monthlyRecurring = roundMoney(
    activeSubscriptions
      .filter(s => s.billing_model_snapshot === 'monthly')
      .reduce((sum, s) => sum + s.unit_price_snapshot * s.quantity, 0)
  );

  return {
    property: { id: Number(property.id), title: property.title },
    catalog,
    subscriptions,
    pending_requests: {
      subscriptions: pendingSubscriptions,
      usage: pendingUsage,
    },
    usage_logs: usageLogs,
    boarders: boarderRows.map(row => ({
      application_id: Number(row.application_id),
      boarder_id: Number(row.boarder_id),
      boarder_name: row.boarder_name || 'Boarder',
      room_id: Number(row.room_id),
      room_title: row.room_title || 'Room',
    })),
    summary: {
      active_catalog_count: catalog.filter(c => c.is_active).length,
      monthly_recurring_revenue: monthlyRecurring,
      pending_requests_count: pendingSubscriptions.length + pendingUsage.length,
      month_billed: roundMoney(Number(monthTotals?.billed ?? 0)),
      month_collected: roundMoney(Number(monthTotals?.collected ?? 0)),
    },
  };
}

export async function createPaidAmenities(
  db: Database,
  propertyId: number,
  landlordId: number,
  items: CreatePaidAmenityInput[]
): Promise<PaidAmenityDto[] | null> {
  const property = await findLandlordOwnedProperty(db, propertyId, landlordId);

  if (!property) {
    return null;
  }

  const createdIds: number[] = [];

  for (const item of items) {
    const isIncluded = Boolean(item.is_included);
    const price = isIncluded ? 0 : roundMoney(Math.max(item.price, 0));
    const isMetered = item.billing_model === 'per_use' && Boolean(item.is_metered);
    const [row] = await db
      .insert(paidAmenities)
      .values({
        property_id: propertyId,
        name: item.name,
        description: item.description ?? null,
        icon: item.icon || 'sparkles',
        billing_model: item.billing_model,
        price,
        unit_label: item.unit_label || 'unit',
        is_metered: isMetered,
        is_included: isIncluded,
        max_slots: item.max_slots ?? null,
        allow_boarder_request: item.allow_boarder_request !== false,
        is_active: true,
        created_by: landlordId,
      })
      .returning({ id: paidAmenities.id });

    createdIds.push(Number(row.id));
  }

  const all = await listCatalogForProperty(db, propertyId, false);
  const createdSet = new Set(createdIds);

  return all.filter(row => createdSet.has(row.id));
}

export async function updatePaidAmenity(
  db: Database,
  amenityId: number,
  landlordId: number,
  patch: Partial<CreatePaidAmenityInput> & { is_active?: boolean }
): Promise<PaidAmenityDto | null> {
  const existing = await findCatalogItem(db, amenityId);

  if (!existing) {
    return null;
  }

  const property = await findLandlordOwnedProperty(db, Number(existing.property_id), landlordId);

  if (!property) {
    return null;
  }

  const billingModel = (patch.billing_model ?? existing.billing_model) as AmenityBillingModel;
  const isIncluded =
    patch.is_included !== undefined ? patch.is_included : Boolean(existing.is_included);
  const price = isIncluded ? 0 : roundMoney(Math.max(patch.price ?? Number(existing.price), 0));
  const isMetered =
    billingModel === 'per_use' &&
    (patch.is_metered !== undefined ? patch.is_metered : Boolean(existing.is_metered));
  const maxSlots = patch.max_slots !== undefined ? patch.max_slots : existing.max_slots;
  const allowBoarderRequest =
    patch.allow_boarder_request !== undefined
      ? Boolean(patch.allow_boarder_request)
      : Boolean(existing.allow_boarder_request);
  const isActive =
    patch.is_active !== undefined ? Boolean(patch.is_active) : Boolean(existing.is_active);

  await db
    .update(paidAmenities)
    .set({
      name: patch.name ?? existing.name,
      description: patch.description !== undefined ? patch.description : existing.description,
      icon: patch.icon ?? existing.icon,
      billing_model: billingModel,
      price,
      unit_label: patch.unit_label ?? existing.unit_label,
      is_metered: isMetered,
      is_included: isIncluded,
      max_slots: maxSlots,
      allow_boarder_request: allowBoarderRequest,
      is_active: isActive,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(paidAmenities.id, amenityId));

  const updated = await findCatalogItem(db, amenityId);

  return updated ? formatCatalog(updated) : null;
}

/**
 * Hard-deletes a catalog item only while nothing references it: subscriptions and usage
 * logs would cascade away and charges would lose their amenity, so used items get archived.
 */
export async function deletePaidAmenity(
  db: Database,
  amenityId: number,
  landlordId: number
): Promise<'deleted' | 'in_use' | null> {
  const existing = await findCatalogItem(db, amenityId);

  if (
    !existing ||
    !(await findLandlordOwnedProperty(db, Number(existing.property_id), landlordId))
  ) {
    return null;
  }

  const unused = (table: typeof tenancyAmenities | typeof amenityUsageLogs | typeof payments) =>
    notExists(
      db
        .select({ one: sql`1` })
        .from(table)
        .where(eq(table.paid_amenity_id, amenityId))
    );
  const deleted = await db
    .delete(paidAmenities)
    .where(
      and(
        eq(paidAmenities.id, amenityId),
        unused(tenancyAmenities),
        unused(amenityUsageLogs),
        unused(payments)
      )
    )
    .returning({ id: paidAmenities.id });

  return deleted.length > 0 ? 'deleted' : 'in_use';
}

export async function listBoarderAmenities(db: Database, boarderId: number) {
  const tenancy = await findConfirmedTenancyForBoarder(db, boarderId);

  if (!tenancy) {
    return null;
  }

  const today = manilaToday();
  const [catalog, subscriptions, usageLogs, charges] = await Promise.all([
    listCatalogForProperty(db, Number(tenancy.property_id), true),
    listSubscriptions(db, eq(tenancyAmenities.application_id, tenancy.application_id)),
    listUsageLogs(db, eq(amenityUsageLogs.application_id, tenancy.application_id), today),
    db
      .select({
        id: payments.id,
        description: payments.description,
        amount: payments.amount,
        due_date: payments.due_date,
        paid_date: payments.paid_date,
        status: payments.status,
        grace_days: properties.late_fee_grace_days,
      })
      .from(payments)
      .leftJoin(properties, eq(payments.property_id, properties.id))
      .where(
        and(
          eq(payments.application_id, tenancy.application_id),
          eq(payments.charge_type, 'amenity')
        )
      )
      .orderBy(desc(payments.due_date), desc(payments.id))
      .limit(50),
  ]);

  const activeMonthlyTotal = roundMoney(
    subscriptions
      .filter(s => s.status === 'active' && s.billing_model_snapshot === 'monthly')
      .reduce((sum, s) => sum + s.unit_price_snapshot * s.quantity, 0)
  );

  return {
    tenancy: {
      application_id: Number(tenancy.application_id),
      property_id: Number(tenancy.property_id),
      property_title: tenancy.property_title,
      room_title: tenancy.room_title,
    },
    active_monthly_total: activeMonthlyTotal,
    catalog,
    subscriptions,
    usage_logs: usageLogs,
    charges: charges.map(row => ({
      id: Number(row.id),
      description: row.description ?? 'Amenity charge',
      amount: roundMoney(Number(row.amount ?? 0)),
      due_date: toDateOnly(row.due_date),
      paid_date: row.paid_date ? toDateOnly(row.paid_date) : null,
      status: effectiveStatus(
        row.status,
        toDateOnly(row.due_date),
        Number(row.grace_days ?? 3),
        today
      ),
    })),
  };
}

export async function cancelTenancyAmenitiesForApplications(
  db: Database,
  applicationIds: number[]
): Promise<void> {
  if (applicationIds.length === 0) {
    return;
  }

  await db
    .update(tenancyAmenities)
    .set({
      status: 'cancelled',
      cancelled_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        inArray(tenancyAmenities.application_id, applicationIds),
        inArray(tenancyAmenities.status, ['pending_approval', 'active'])
      )
    );

  await db
    .update(amenityUsageLogs)
    .set({
      status: 'rejected',
      rejection_reason: 'Tenancy ended',
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        inArray(amenityUsageLogs.application_id, applicationIds),
        eq(amenityUsageLogs.status, 'pending_approval')
      )
    );
}
