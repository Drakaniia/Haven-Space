import { eq, sql } from 'drizzle-orm';

import { paidAmenities, tenancyAmenities, type Database } from '../../../db';
import {
  assertSlotCapacity,
  findCatalogItem,
  findLandlordOwnedProperty,
  listSubscriptions,
} from './amenity-queries';
import { AmenityRuleError, type TenancyAmenityDto } from './amenity-types';
import { roundMoney } from './helpers';
import { insertNotification } from './notify';

export async function rejectTenancyAmenity(
  db: Database,
  subscriptionId: number,
  landlordId: number,
  reason?: string | null
): Promise<TenancyAmenityDto> {
  const [row] = await db
    .select({
      id: tenancyAmenities.id,
      property_id: tenancyAmenities.property_id,
      boarder_id: tenancyAmenities.boarder_id,
      status: tenancyAmenities.status,
      amenity_name: paidAmenities.name,
    })
    .from(tenancyAmenities)
    .innerJoin(paidAmenities, eq(tenancyAmenities.paid_amenity_id, paidAmenities.id))
    .where(eq(tenancyAmenities.id, subscriptionId))
    .limit(1);

  if (!row || !(await findLandlordOwnedProperty(db, Number(row.property_id), landlordId))) {
    throw new AmenityRuleError(404, 'not_found', 'Request not found');
  }

  if (row.status !== 'pending_approval') {
    throw new AmenityRuleError(409, 'already_reviewed', 'Request has already been reviewed');
  }

  await db
    .update(tenancyAmenities)
    .set({
      status: 'rejected',
      rejection_reason: reason || null,
      approved_by: landlordId,
      approved_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(tenancyAmenities.id, subscriptionId));

  await insertNotification(db, {
    userId: Number(row.boarder_id),
    type: 'amenity_rejected',
    title: `Amenity request declined: ${row.amenity_name}`,
    message: reason
      ? `Your request for ${row.amenity_name} was declined: ${reason}`
      : `Your request for ${row.amenity_name} was declined by your landlord.`,
    metadata: { tenancy_amenity_id: subscriptionId },
  });

  const rows = await listSubscriptions(db, eq(tenancyAmenities.id, subscriptionId));

  return rows[0];
}

export async function updateTenancyAmenity(
  db: Database,
  subscriptionId: number,
  landlordId: number,
  patch: { unit_price_snapshot?: number; quantity?: number }
): Promise<TenancyAmenityDto> {
  const [row] = await db
    .select()
    .from(tenancyAmenities)
    .where(eq(tenancyAmenities.id, subscriptionId))
    .limit(1);

  if (!row || !(await findLandlordOwnedProperty(db, Number(row.property_id), landlordId))) {
    throw new AmenityRuleError(404, 'not_found', 'Subscription not found');
  }

  if (row.status !== 'active') {
    throw new AmenityRuleError(409, 'not_active', 'Only active subscriptions can be updated');
  }

  const nextQty =
    patch.quantity !== undefined
      ? Math.min(Math.max(Math.round(patch.quantity), 1), 20)
      : row.quantity;
  const delta = nextQty - Number(row.quantity);

  if (delta > 0) {
    const catalog = await findCatalogItem(db, Number(row.paid_amenity_id));

    if (catalog) {
      await assertSlotCapacity(
        db,
        Number(catalog.id),
        catalog.max_slots !== null ? Number(catalog.max_slots) : null,
        delta
      );
    }
  }

  const nextPrice =
    patch.unit_price_snapshot !== undefined
      ? roundMoney(Math.max(patch.unit_price_snapshot, 0))
      : roundMoney(Number(row.unit_price_snapshot));

  await db
    .update(tenancyAmenities)
    .set({
      quantity: nextQty,
      unit_price_snapshot: nextPrice,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(tenancyAmenities.id, subscriptionId));

  const rows = await listSubscriptions(db, eq(tenancyAmenities.id, subscriptionId));

  return rows[0];
}

export async function cancelTenancyAmenity(
  db: Database,
  subscriptionId: number,
  actor: { role: 'landlord' | 'boarder'; userId: number }
): Promise<TenancyAmenityDto> {
  const [row] = await db
    .select({
      id: tenancyAmenities.id,
      property_id: tenancyAmenities.property_id,
      boarder_id: tenancyAmenities.boarder_id,
      status: tenancyAmenities.status,
    })
    .from(tenancyAmenities)
    .where(eq(tenancyAmenities.id, subscriptionId))
    .limit(1);

  if (!row) {
    throw new AmenityRuleError(404, 'not_found', 'Subscription not found');
  }

  if (actor.role === 'boarder' && Number(row.boarder_id) !== actor.userId) {
    throw new AmenityRuleError(404, 'not_found', 'Subscription not found');
  }

  if (
    actor.role === 'landlord' &&
    !(await findLandlordOwnedProperty(db, Number(row.property_id), actor.userId))
  ) {
    throw new AmenityRuleError(404, 'not_found', 'Subscription not found');
  }

  if (row.status !== 'active' && row.status !== 'pending_approval') {
    throw new AmenityRuleError(409, 'cannot_cancel', 'Subscription is already closed');
  }

  await db
    .update(tenancyAmenities)
    .set({
      status: 'cancelled',
      cancelled_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(tenancyAmenities.id, subscriptionId));

  const rows = await listSubscriptions(db, eq(tenancyAmenities.id, subscriptionId));

  return rows[0];
}
