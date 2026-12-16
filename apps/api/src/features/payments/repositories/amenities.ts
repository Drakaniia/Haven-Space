import type { AmenityBillingModel } from '@haven-space/contracts/payments';
import {
  findCatalogItem,
  findConfirmedTenancyForBoarder,
  findLandlordOwnedProperty,
  listCatalogForProperty,
  listSubscriptions,
  listUsageLogs,
} from './amenity-queries';
import {
  formatCatalog,
  type AmenityBoarderSummary,
  type CreatePaidAmenityInput,
  type PaidAmenityDto,
} from './amenity-types';
import { effectiveStatus, manilaToday, roundMoney, toDateOnly } from './helpers';

export async function listLandlordPropertyAmenities(
  db: D1Database,
  propertyId: number,
  landlordId: number
) {
  const property = await findLandlordOwnedProperty(db, propertyId, landlordId);

  if (!property) {
    return null;
  }

  const today = manilaToday();
  const monthPrefix = today.slice(0, 7);
  const [catalog, subscriptions, usageLogs, boarderRows, monthTotals] = await Promise.all([
    listCatalogForProperty(db, propertyId, false),
    listSubscriptions(db, 'ta.property_id = ?', [propertyId]),
    listUsageLogs(db, 'ul.property_id = ?', [propertyId], today),
    db
      .prepare(
        `
          SELECT
            app.id AS application_id,
            app.boarder_id,
            TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS boarder_name,
            app.room_id,
            COALESCE(r.room_number, r.title, 'Room') AS room_title
          FROM applications app
          JOIN rooms r ON app.room_id = r.id
          JOIN users u ON app.boarder_id = u.id
          WHERE r.property_id = ?
            AND app.status = 'confirmed'
            AND app.deleted_at IS NULL
            AND u.deleted_at IS NULL
          ORDER BY room_title ASC, boarder_name ASC
        `
      )
      .bind(propertyId)
      .all<AmenityBoarderSummary>(),
    db
      .prepare(
        `
          SELECT
            COALESCE(SUM(amount), 0) AS billed,
            COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0) AS collected
          FROM payments
          WHERE property_id = ?
            AND charge_type = 'amenity'
            AND status <> 'cancelled'
            AND substr(due_date, 1, 7) = ?
        `
      )
      .bind(propertyId, monthPrefix)
      .first<{ billed: number | string; collected: number | string }>(),
  ]);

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
    boarders: (boarderRows.results ?? []).map(row => ({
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
  db: D1Database,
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
    const isMetered = item.billing_model === 'per_use' && Boolean(item.is_metered) ? 1 : 0;
    const result = await db
      .prepare(
        `
          INSERT INTO paid_amenities (
            property_id, name, description, icon, billing_model, price,
            unit_label, is_metered, is_included, max_slots, allow_boarder_request,
            is_active, created_by, created_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `
      )
      .bind(
        propertyId,
        item.name,
        item.description ?? null,
        item.icon || 'sparkles',
        item.billing_model,
        price,
        item.unit_label || 'unit',
        isMetered,
        isIncluded ? 1 : 0,
        item.max_slots ?? null,
        item.allow_boarder_request === false ? 0 : 1,
        landlordId
      )
      .run();

    createdIds.push(Number(result.meta.last_row_id));
  }

  const all = await listCatalogForProperty(db, propertyId, false);
  const createdSet = new Set(createdIds);

  return all.filter(row => createdSet.has(row.id));
}

export async function updatePaidAmenity(
  db: D1Database,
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
    patch.is_included !== undefined ? patch.is_included : Number(existing.is_included) === 1;
  const price = isIncluded ? 0 : roundMoney(Math.max(patch.price ?? Number(existing.price), 0));
  const isMetered =
    billingModel === 'per_use' &&
    (patch.is_metered !== undefined ? patch.is_metered : Number(existing.is_metered) === 1)
      ? 1
      : 0;
  const maxSlots = patch.max_slots !== undefined ? patch.max_slots : existing.max_slots;
  const allowBoarderRequest =
    patch.allow_boarder_request !== undefined
      ? patch.allow_boarder_request
        ? 1
        : 0
      : Number(existing.allow_boarder_request);
  const isActive =
    patch.is_active !== undefined ? (patch.is_active ? 1 : 0) : Number(existing.is_active);

  await db
    .prepare(
      `
        UPDATE paid_amenities
        SET name = ?,
            description = ?,
            icon = ?,
            billing_model = ?,
            price = ?,
            unit_label = ?,
            is_metered = ?,
            is_included = ?,
            max_slots = ?,
            allow_boarder_request = ?,
            is_active = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(
      patch.name ?? existing.name,
      patch.description !== undefined ? patch.description : existing.description,
      patch.icon ?? existing.icon,
      billingModel,
      price,
      patch.unit_label ?? existing.unit_label,
      isMetered,
      isIncluded ? 1 : 0,
      maxSlots,
      allowBoarderRequest,
      isActive,
      amenityId
    )
    .run();

  const updated = await findCatalogItem(db, amenityId);

  return updated ? formatCatalog(updated) : null;
}

export async function listBoarderAmenities(db: D1Database, boarderId: number) {
  const tenancy = await findConfirmedTenancyForBoarder(db, boarderId);

  if (!tenancy) {
    return null;
  }

  const today = manilaToday();
  const [catalog, subscriptions, usageLogs, charges] = await Promise.all([
    listCatalogForProperty(db, Number(tenancy.property_id), true),
    listSubscriptions(db, 'ta.application_id = ?', [tenancy.application_id]),
    listUsageLogs(db, 'ul.application_id = ?', [tenancy.application_id], today),
    db
      .prepare(
        `
          SELECT pay.id, pay.description, pay.amount, pay.due_date, pay.paid_date, pay.status, pr.late_fee_grace_days AS grace_days
          FROM payments pay
          LEFT JOIN properties pr ON pay.property_id = pr.id
          WHERE pay.application_id = ?
            AND pay.charge_type = 'amenity'
          ORDER BY pay.due_date DESC, pay.id DESC
          LIMIT 50
        `
      )
      .bind(tenancy.application_id)
      .all<{
        id: number;
        description: string | null;
        amount: number | string;
        due_date: string;
        paid_date: string | null;
        status: string;
        grace_days: number | null;
      }>(),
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
    charges: (charges.results ?? []).map(row => ({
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

/** Auto-cancel active/pending amenity subscriptions and pending usage requests when a tenancy ends. */
export async function cancelTenancyAmenitiesForApplications(
  db: D1Database,
  applicationIds: number[]
): Promise<void> {
  if (applicationIds.length === 0) {
    return;
  }

  const placeholders = applicationIds.map(() => '?').join(', ');

  await db
    .prepare(
      `
        UPDATE tenancy_amenities
        SET status = 'cancelled',
            cancelled_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE application_id IN (${placeholders})
          AND status IN ('pending_approval', 'active')
      `
    )
    .bind(...applicationIds)
    .run();

  await db
    .prepare(
      `
        UPDATE amenity_usage_logs
        SET status = 'rejected',
            rejection_reason = 'Tenancy ended',
            updated_at = CURRENT_TIMESTAMP
        WHERE application_id IN (${placeholders})
          AND status = 'pending_approval'
      `
    )
    .bind(...applicationIds)
    .run();
}
