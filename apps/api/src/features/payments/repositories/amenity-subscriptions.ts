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
  db: D1Database,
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
      .prepare(
        `
          UPDATE tenancy_amenities
          SET status = 'active',
              anchor_day = ?,
              next_bill_date = ?,
              last_billed_date = ?,
              approved_by = ?,
              approved_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `
      )
      .bind(anchorDay, nextBill, today, opts.actorId, opts.subscriptionId)
      .run();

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
      .prepare(
        `
          UPDATE tenancy_amenities
          SET status = 'completed',
              approved_by = ?,
              approved_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `
      )
      .bind(opts.actorId, opts.subscriptionId)
      .run();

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

  const rows = await listSubscriptions(db, 'ta.id = ?', [opts.subscriptionId]);

  return rows[0];
}

export async function assignTenancyAmenity(
  db: D1Database,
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
  const insert = await db
    .prepare(
      `
        INSERT INTO tenancy_amenities (
          paid_amenity_id, application_id, property_id, boarder_id, room_id,
          status, quantity, unit_price_snapshot, billing_model_snapshot, notes,
          requested_by, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, 'pending_approval', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `
    )
    .bind(
      amenityId,
      tenancy.application_id,
      propertyId,
      tenancy.boarder_id,
      tenancy.room_id,
      quantity,
      unitPrice,
      catalog.billing_model,
      input.notes ?? null,
      landlordId
    )
    .run();

  return await activateSubscriptionAndBill(db, {
    subscriptionId: Number(insert.meta.last_row_id),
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
  db: D1Database,
  subscriptionId: number,
  landlordId: number,
  dueDateOverride?: string | null
): Promise<TenancyAmenityDto> {
  const row = await db
    .prepare('SELECT * FROM tenancy_amenities WHERE id = ?')
    .bind(subscriptionId)
    .first<{
      id: number;
      paid_amenity_id: number;
      application_id: number;
      property_id: number;
      status: string;
      quantity: number;
      unit_price_snapshot: number | string;
    }>();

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
  db: D1Database,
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
    Number(catalog.is_active) !== 1
  ) {
    throw new AmenityRuleError(404, 'not_found', 'Amenity not available');
  }

  if (Number(catalog.allow_boarder_request) !== 1) {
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
  const insert = await db
    .prepare(
      `
        INSERT INTO tenancy_amenities (
          paid_amenity_id, application_id, property_id, boarder_id, room_id,
          status, quantity, unit_price_snapshot, billing_model_snapshot, notes,
          requested_by, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, 'pending_approval', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `
    )
    .bind(
      amenityId,
      tenancy.application_id,
      tenancy.property_id,
      boarderId,
      tenancy.room_id,
      quantity,
      unitPrice,
      catalog.billing_model,
      input.notes ?? null,
      boarderId
    )
    .run();

  const subscriptionId = Number(insert.meta.last_row_id);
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

  const rows = await listSubscriptions(db, 'ta.id = ?', [subscriptionId]);

  return rows[0];
}
