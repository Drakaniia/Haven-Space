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
  db: D1Database,
  subscriptionId: number,
  landlordId: number,
  reason?: string | null
): Promise<TenancyAmenityDto> {
  const row = await db
    .prepare(
      `
        SELECT ta.id, ta.property_id, ta.boarder_id, ta.status, pa.name AS amenity_name
        FROM tenancy_amenities ta
        JOIN paid_amenities pa ON ta.paid_amenity_id = pa.id
        WHERE ta.id = ?
      `
    )
    .bind(subscriptionId)
    .first<{
      id: number;
      property_id: number;
      boarder_id: number;
      status: string;
      amenity_name: string;
    }>();

  if (!row || !(await findLandlordOwnedProperty(db, Number(row.property_id), landlordId))) {
    throw new AmenityRuleError(404, 'not_found', 'Request not found');
  }

  if (row.status !== 'pending_approval') {
    throw new AmenityRuleError(409, 'already_reviewed', 'Request has already been reviewed');
  }

  await db
    .prepare(
      `
        UPDATE tenancy_amenities
        SET status = 'rejected',
            rejection_reason = ?,
            approved_by = ?,
            approved_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(reason || null, landlordId, subscriptionId)
    .run();

  await insertNotification(db, {
    userId: Number(row.boarder_id),
    type: 'amenity_rejected',
    title: `Amenity request declined: ${row.amenity_name}`,
    message: reason
      ? `Your request for ${row.amenity_name} was declined: ${reason}`
      : `Your request for ${row.amenity_name} was declined by your landlord.`,
    metadata: { tenancy_amenity_id: subscriptionId },
  });

  const rows = await listSubscriptions(db, 'ta.id = ?', [subscriptionId]);

  return rows[0];
}

export async function updateTenancyAmenity(
  db: D1Database,
  subscriptionId: number,
  landlordId: number,
  patch: { unit_price_snapshot?: number; quantity?: number }
): Promise<TenancyAmenityDto> {
  const row = await db
    .prepare('SELECT * FROM tenancy_amenities WHERE id = ?')
    .bind(subscriptionId)
    .first<{
      id: number;
      paid_amenity_id: number;
      property_id: number;
      status: string;
      quantity: number;
      unit_price_snapshot: number | string;
    }>();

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
    .prepare(
      `
        UPDATE tenancy_amenities
        SET quantity = ?, unit_price_snapshot = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(nextQty, nextPrice, subscriptionId)
    .run();

  const rows = await listSubscriptions(db, 'ta.id = ?', [subscriptionId]);

  return rows[0];
}

export async function cancelTenancyAmenity(
  db: D1Database,
  subscriptionId: number,
  actor: { role: 'landlord' | 'boarder'; userId: number }
): Promise<TenancyAmenityDto> {
  const row = await db
    .prepare('SELECT id, property_id, boarder_id, status FROM tenancy_amenities WHERE id = ?')
    .bind(subscriptionId)
    .first<{ id: number; property_id: number; boarder_id: number; status: string }>();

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
    .prepare(
      `
        UPDATE tenancy_amenities
        SET status = 'cancelled',
            cancelled_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(subscriptionId)
    .run();

  const rows = await listSubscriptions(db, 'ta.id = ?', [subscriptionId]);

  return rows[0];
}
