import { eq, sql } from 'drizzle-orm';

import { tenancyAmenities, type Database } from '../../../db';
import type { AmenityBillingModel } from '@haven-space/contracts/payments';
import {
  anchorDayForTenancy,
  assertSlotCapacity,
  findCatalogItem,
  findConfirmedTenancyByApplication,
  findConfirmedTenancyForBoarder,
  findLandlordOwnedProperty,
  insertAmenityCharge,
  listSubscriptions,
  nextClampedMonthlyBillDate,
} from './amenity-queries';
import {
  AmenityRuleError,
  type ActiveTenancyRow,
  type CatalogRow,
  type TenancyAmenityDto,
} from './amenity-types';
import { addDays, manilaToday, roundMoney } from './helpers';
import { insertNotification } from './notify';

async function activateSubscriptionAndBill(
  db: Database,
  opts: {
    subscriptionId: number;
    catalog: CatalogRow;
    tenancy: ActiveTenancyRow;
    quantity: number;
    unitPrice: number;
    actorId: number;
    dueDate: string;
    notifyType: 'amenity_approved' | 'amenity_assigned';
  }
): Promise<TenancyAmenityDto> {
  const today = manilaToday();
  const model = opts.catalog.billing_model as AmenityBillingModel;
  const total = roundMoney(opts.unitPrice * opts.quantity);
  const qtySuffix = opts.quantity > 1 ? ` (×${opts.quantity})` : '';

  if (model === 'monthly') {
    const anchorDay = anchorDayForTenancy(opts.tenancy);
    const nextBill = nextClampedMonthlyBillDate(anchorDay, today);

    await db
      .update(tenancyAmenities)
      .set({
        status: 'active',
        anchor_day: anchorDay,
        next_bill_date: nextBill,
        last_billed_date: today,
        approved_by: opts.actorId,
        approved_at: sql`CURRENT_TIMESTAMP`,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(eq(tenancyAmenities.id, opts.subscriptionId));

    if (total > 0) {
      await insertAmenityCharge(db, {
        boarderId: Number(opts.tenancy.boarder_id),
        landlordId: Number(opts.tenancy.landlord_id),
        roomId: Number(opts.tenancy.room_id),
        propertyId: Number(opts.tenancy.property_id),
        applicationId: Number(opts.tenancy.application_id),
        amount: total,
        dueDate: opts.dueDate,
        description: `${opts.catalog.name}${qtySuffix} — Initial month`,
        generationKey: `amenity_init:${opts.subscriptionId}`,
        createdBy: opts.actorId,
        paidAmenityId: Number(opts.catalog.id),
        tenancyAmenityId: opts.subscriptionId,
      });
    }
  } else {
    await db
      .update(tenancyAmenities)
      .set({
        status: 'completed',
        approved_by: opts.actorId,
        approved_at: sql`CURRENT_TIMESTAMP`,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(eq(tenancyAmenities.id, opts.subscriptionId));

    if (total > 0) {
      await insertAmenityCharge(db, {
        boarderId: Number(opts.tenancy.boarder_id),
        landlordId: Number(opts.tenancy.landlord_id),
        roomId: Number(opts.tenancy.room_id),
        propertyId: Number(opts.tenancy.property_id),
        applicationId: Number(opts.tenancy.application_id),
        amount: total,
        dueDate: opts.dueDate,
        description: `${opts.catalog.name}${qtySuffix}`,
        generationKey: `amenity_once:${opts.subscriptionId}`,
        createdBy: opts.actorId,
        paidAmenityId: Number(opts.catalog.id),
        tenancyAmenityId: opts.subscriptionId,
      });
    }
  }

  await insertNotification(db, {
    userId: Number(opts.tenancy.boarder_id),
    type: opts.notifyType,
    title:
      opts.notifyType === 'amenity_approved'
        ? `Amenity approved: ${opts.catalog.name}`
        : `Amenity added: ${opts.catalog.name}`,
    message:
      total > 0
        ? `${opts.catalog.name}${qtySuffix} (₱${total.toLocaleString()}) is active. Due ${
            opts.dueDate
          }.`
        : `${opts.catalog.name}${qtySuffix} is now active on your tenancy.`,
    metadata: {
      tenancy_amenity_id: opts.subscriptionId,
      paid_amenity_id: Number(opts.catalog.id),
      amount: total,
    },
  });

  const rows = await listSubscriptions(db, eq(tenancyAmenities.id, opts.subscriptionId));

  return rows[0];
}

export async function assignTenancyAmenity(
  db: Database,
  propertyId: number,
  amenityId: number,
  landlordId: number,
  input: {
    application_id: number;
    quantity?: number;
    due_date?: string | null;
    notes?: string | null;
  }
): Promise<TenancyAmenityDto> {
  const property = await findLandlordOwnedProperty(db, propertyId, landlordId);

  if (!property) {
    throw new AmenityRuleError(404, 'not_found', 'Property not found');
  }

  const catalog = await findCatalogItem(db, amenityId);

  if (!catalog || Number(catalog.property_id) !== propertyId) {
    throw new AmenityRuleError(404, 'not_found', 'Amenity not found');
  }

  if (catalog.billing_model === 'per_use') {
    throw new AmenityRuleError(400, 'invalid_model', 'Use usage logging for per-use amenities');
  }

  const tenancy = await findConfirmedTenancyByApplication(db, input.application_id, propertyId);

  if (!tenancy) {
    throw new AmenityRuleError(404, 'tenancy_not_found', 'Active confirmed tenancy not found');
  }

  const quantity = Math.min(Math.max(Math.round(input.quantity ?? 1), 1), 20);

  await assertSlotCapacity(
    db,
    amenityId,
    catalog.max_slots !== null ? Number(catalog.max_slots) : null,
    quantity
  );

  const unitPrice = roundMoney(Number(catalog.price ?? 0));
  const dueDate = input.due_date ?? addDays(manilaToday(), 3);
  const [inserted] = await db
    .insert(tenancyAmenities)
    .values({
      paid_amenity_id: amenityId,
      application_id: tenancy.application_id,
      property_id: propertyId,
      boarder_id: tenancy.boarder_id,
      room_id: tenancy.room_id,
      status: 'pending_approval',
      quantity,
      unit_price_snapshot: unitPrice,
      billing_model_snapshot: catalog.billing_model,
      notes: input.notes ?? null,
      requested_by: landlordId,
    })
    .returning({ id: tenancyAmenities.id });

  return await activateSubscriptionAndBill(db, {
    subscriptionId: Number(inserted.id),
    catalog,
    tenancy,
    quantity,
    unitPrice,
    actorId: landlordId,
    dueDate,
    notifyType: 'amenity_assigned',
  });
}

export async function approveTenancyAmenity(
  db: Database,
  subscriptionId: number,
  landlordId: number,
  dueDateOverride?: string | null
): Promise<TenancyAmenityDto> {
  const [row] = await db
    .select()
    .from(tenancyAmenities)
    .where(eq(tenancyAmenities.id, subscriptionId))
    .limit(1);

  if (!row) {
    throw new AmenityRuleError(404, 'not_found', 'Request not found');
  }

  const property = await findLandlordOwnedProperty(db, Number(row.property_id), landlordId);

  if (!property) {
    throw new AmenityRuleError(404, 'not_found', 'Request not found');
  }

  if (row.status !== 'pending_approval') {
    throw new AmenityRuleError(409, 'already_reviewed', 'Request has already been reviewed');
  }

  const catalog = await findCatalogItem(db, Number(row.paid_amenity_id));
  const tenancy = await findConfirmedTenancyByApplication(db, Number(row.application_id));

  if (!catalog || !tenancy) {
    throw new AmenityRuleError(409, 'tenancy_inactive', 'Tenancy or amenity is no longer active');
  }

  await assertSlotCapacity(
    db,
    Number(catalog.id),
    catalog.max_slots !== null ? Number(catalog.max_slots) : null,
    Number(row.quantity)
  );

  return await activateSubscriptionAndBill(db, {
    subscriptionId,
    catalog,
    tenancy,
    quantity: Number(row.quantity),
    unitPrice: roundMoney(Number(row.unit_price_snapshot)),
    actorId: landlordId,
    dueDate: dueDateOverride ?? addDays(manilaToday(), 3),
    notifyType: 'amenity_approved',
  });
}

export async function requestBoarderAmenity(
  db: Database,
  amenityId: number,
  boarderId: number,
  input: { quantity?: number; notes?: string | null }
): Promise<TenancyAmenityDto> {
  const tenancy = await findConfirmedTenancyForBoarder(db, boarderId);

  if (!tenancy) {
    throw new AmenityRuleError(403, 'no_tenancy', 'Confirmed tenancy required');
  }

  const catalog = await findCatalogItem(db, amenityId);

  if (
    !catalog ||
    Number(catalog.property_id) !== Number(tenancy.property_id) ||
    !Boolean(catalog.is_active)
  ) {
    throw new AmenityRuleError(404, 'not_found', 'Amenity not available');
  }

  if (!Boolean(catalog.allow_boarder_request)) {
    throw new AmenityRuleError(
      403,
      'requests_disabled',
      'This amenity is assigned by your landlord'
    );
  }

  if (catalog.billing_model === 'per_use') {
    throw new AmenityRuleError(400, 'invalid_model', 'Use usage-request for per-use amenities');
  }

  const quantity = Math.min(Math.max(Math.round(input.quantity ?? 1), 1), 20);

  await assertSlotCapacity(
    db,
    amenityId,
    catalog.max_slots !== null ? Number(catalog.max_slots) : null,
    quantity
  );

  const unitPrice = roundMoney(Number(catalog.price ?? 0));
  const [inserted] = await db
    .insert(tenancyAmenities)
    .values({
      paid_amenity_id: amenityId,
      application_id: tenancy.application_id,
      property_id: tenancy.property_id,
      boarder_id: boarderId,
      room_id: tenancy.room_id,
      status: 'pending_approval',
      quantity,
      unit_price_snapshot: unitPrice,
      billing_model_snapshot: catalog.billing_model,
      notes: input.notes ?? null,
      requested_by: boarderId,
    })
    .returning({ id: tenancyAmenities.id });

  const subscriptionId = Number(inserted.id);
  const total = roundMoney(unitPrice * quantity);

  await insertNotification(db, {
    userId: Number(tenancy.landlord_id),
    type: 'amenity_request',
    title: `Amenity request: ${catalog.name}`,
    message: `${tenancy.boarder_name} requested ${quantity}× ${
      catalog.name
    } (₱${total.toLocaleString()}).`,
    metadata: { tenancy_amenity_id: subscriptionId, property_id: Number(tenancy.property_id) },
  });

  const rows = await listSubscriptions(db, eq(tenancyAmenities.id, subscriptionId));

  return rows[0];
}
