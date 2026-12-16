import { accessiblePropertyClause } from '../../property-access/repositories/helpers';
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

const PROPERTY_ACCESS = `(${accessiblePropertyClause()})`;

export function anchorDayForTenancy(
  tenancy: Pick<ActiveTenancyRow, 'next_due_date' | 'created_at'>
): number {
  const dateStr = toDateOnly(tenancy.next_due_date || tenancy.created_at) || manilaToday();
  const day = Number(dateStr.split('-')[2]);

  return Number.isFinite(day) && day >= 1 && day <= 31 ? day : 1;
}

/** First rent-aligned billing date strictly > today + 14 days so mid-cycle activation is not double-billed. */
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

async function activeSlotsUsed(db: D1Database, paidAmenityId: number): Promise<number> {
  const row = await db
    .prepare(
      `
        SELECT COALESCE(SUM(quantity), 0) AS used
        FROM tenancy_amenities
        WHERE paid_amenity_id = ?
          AND status = 'active'
      `
    )
    .bind(paidAmenityId)
    .first<{ used: number | string }>();

  return Number(row?.used ?? 0);
}

export async function assertSlotCapacity(
  db: D1Database,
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
  db: D1Database,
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
  const result = await db
    .prepare(
      `
        INSERT INTO payments (
          boarder_id, landlord_id, room_id, property_id, application_id,
          charge_type, description, amount, due_date, status, generation_key,
          created_by, paid_amenity_id, tenancy_amenity_id, amenity_usage_log_id,
          created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, 'amenity', ?, ?, ?, 'pending', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `
    )
    .bind(
      input.boarderId,
      input.landlordId,
      input.roomId,
      input.propertyId,
      input.applicationId,
      input.description,
      roundMoney(input.amount),
      toDateOnly(input.dueDate),
      input.generationKey ?? null,
      input.createdBy,
      input.paidAmenityId,
      input.tenancyAmenityId ?? null,
      input.amenityUsageLogId ?? null
    )
    .run();

  return Number(result.meta.last_row_id);
}

export async function findCatalogItem(
  db: D1Database,
  amenityId: number
): Promise<CatalogRow | null> {
  return await db
    .prepare(
      `
        SELECT
          pa.*,
          COALESCE((
            SELECT SUM(ta.quantity)
            FROM tenancy_amenities ta
            WHERE ta.paid_amenity_id = pa.id AND ta.status = 'active'
          ), 0) AS active_slots
        FROM paid_amenities pa
        WHERE pa.id = ?
      `
    )
    .bind(amenityId)
    .first<CatalogRow>();
}

export async function findLandlordOwnedProperty(
  db: D1Database,
  propertyId: number,
  landlordId: number
): Promise<{ id: number; owner_id: number; title: string } | null> {
  return await db
    .prepare(
      `
        SELECT id, landlord_id AS owner_id, title
        FROM properties
        WHERE id = ?
          AND deleted_at IS NULL
          AND ${PROPERTY_ACCESS}
      `
    )
    .bind(propertyId, landlordId, landlordId)
    .first<{ id: number; owner_id: number; title: string }>();
}

export async function findConfirmedTenancyByApplication(
  db: D1Database,
  applicationId: number,
  propertyId?: number
): Promise<ActiveTenancyRow | null> {
  return await db
    .prepare(
      `
        SELECT
          app.id AS application_id,
          app.boarder_id,
          p.landlord_id,
          p.id AS property_id,
          p.title AS property_title,
          app.room_id,
          COALESCE(r.room_number, r.title, 'Room') AS room_title,
          TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS boarder_name,
          app.next_due_date,
          app.created_at
        FROM applications app
        JOIN rooms r ON app.room_id = r.id
        JOIN properties p ON r.property_id = p.id
        JOIN users u ON app.boarder_id = u.id
        WHERE app.id = ?
          AND app.status = 'confirmed'
          AND app.deleted_at IS NULL
          AND r.deleted_at IS NULL
          AND p.deleted_at IS NULL
          ${propertyId ? 'AND p.id = ?' : ''}
        LIMIT 1
      `
    )
    .bind(...(propertyId ? [applicationId, propertyId] : [applicationId]))
    .first<ActiveTenancyRow>();
}

export async function findConfirmedTenancyForBoarder(
  db: D1Database,
  boarderId: number
): Promise<ActiveTenancyRow | null> {
  return await db
    .prepare(
      `
        SELECT
          app.id AS application_id,
          app.boarder_id,
          p.landlord_id,
          p.id AS property_id,
          p.title AS property_title,
          app.room_id,
          COALESCE(r.room_number, r.title, 'Room') AS room_title,
          TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS boarder_name,
          app.next_due_date,
          app.created_at
        FROM applications app
        JOIN rooms r ON app.room_id = r.id
        JOIN properties p ON r.property_id = p.id
        JOIN users u ON app.boarder_id = u.id
        WHERE app.boarder_id = ?
          AND app.status = 'confirmed'
          AND app.deleted_at IS NULL
          AND r.deleted_at IS NULL
          AND p.deleted_at IS NULL
        ORDER BY app.created_at DESC
        LIMIT 1
      `
    )
    .bind(boarderId)
    .first<ActiveTenancyRow>();
}

export async function listCatalogForProperty(
  db: D1Database,
  propertyId: number,
  activeOnly = false
): Promise<PaidAmenityDto[]> {
  const rows = await db
    .prepare(
      `
        SELECT
          pa.*,
          COALESCE((
            SELECT SUM(ta.quantity)
            FROM tenancy_amenities ta
            WHERE ta.paid_amenity_id = pa.id AND ta.status = 'active'
          ), 0) AS active_slots
        FROM paid_amenities pa
        WHERE pa.property_id = ?
          ${activeOnly ? 'AND pa.is_active = 1' : ''}
        ORDER BY pa.is_active DESC, pa.name ASC
      `
    )
    .bind(propertyId)
    .all<CatalogRow>();

  return (rows.results ?? []).map(formatCatalog);
}

export async function listSubscriptions(
  db: D1Database,
  whereClause: string,
  binds: unknown[]
): Promise<TenancyAmenityDto[]> {
  const rows = await db
    .prepare(
      `
        SELECT
          ta.*,
          pa.name AS amenity_name,
          pa.icon AS amenity_icon,
          pa.unit_label AS unit_label,
          TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS boarder_name,
          COALESCE(r.room_number, r.title, 'Room') AS room_title
        FROM tenancy_amenities ta
        JOIN paid_amenities pa ON ta.paid_amenity_id = pa.id
        JOIN users u ON ta.boarder_id = u.id
        JOIN rooms r ON ta.room_id = r.id
        WHERE ${whereClause}
        ORDER BY ta.created_at DESC, ta.id DESC
      `
    )
    .bind(...binds)
    .all<TenancyAmenityRow>();

  return (rows.results ?? []).map(formatSubscription);
}

export async function listUsageLogs(
  db: D1Database,
  whereClause: string,
  binds: unknown[],
  today: string
): Promise<AmenityUsageLogDto[]> {
  const rows = await db
    .prepare(
      `
        SELECT
          ul.*,
          pa.name AS amenity_name,
          pa.unit_label AS unit_label,
          pa.is_metered AS is_metered,
          TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS boarder_name,
          COALESCE(r.room_number, r.title, 'Room') AS room_title,
          pay.status AS payment_stored_status,
          pay.due_date AS payment_due_date,
          pr.late_fee_grace_days AS grace_days
        FROM amenity_usage_logs ul
        JOIN paid_amenities pa ON ul.paid_amenity_id = pa.id
        JOIN applications app ON ul.application_id = app.id
        JOIN rooms r ON app.room_id = r.id
        JOIN users u ON ul.boarder_id = u.id
        LEFT JOIN payments pay ON ul.payment_id = pay.id
        LEFT JOIN properties pr ON ul.property_id = pr.id
        WHERE ${whereClause}
        ORDER BY ul.created_at DESC, ul.id DESC
        LIMIT 100
      `
    )
    .bind(...binds)
    .all<UsageLogRow>();

  return (rows.results ?? []).map(row => formatUsageLog(row, today));
}
