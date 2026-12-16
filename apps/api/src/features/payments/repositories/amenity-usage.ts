import {
  findCatalogItem,
  findConfirmedTenancyByApplication,
  findConfirmedTenancyForBoarder,
  findLandlordOwnedProperty,
  insertAmenityCharge,
  listUsageLogs,
} from './amenity-queries';
import { AmenityRuleError, type AmenityUsageLogDto, type UsageLogRow } from './amenity-types';
import { addDays, manilaToday, roundMoney } from './helpers';
import { insertNotification } from './notify';

export async function logAmenityUsage(
  db: D1Database,
  propertyId: number,
  amenityId: number,
  landlordId: number,
  input: {
    application_ids: number[];
    quantity?: number | null;
    previous_reading?: number | null;
    current_reading?: number | null;
    due_date?: string | null;
    usage_date?: string | null;
    notes?: string | null;
  }
): Promise<AmenityUsageLogDto[]> {
  const property = await findLandlordOwnedProperty(db, propertyId, landlordId);

  if (!property) {
    throw new AmenityRuleError(404, 'not_found', 'Property not found');
  }

  const catalog = await findCatalogItem(db, amenityId);

  if (!catalog || Number(catalog.property_id) !== propertyId) {
    throw new AmenityRuleError(404, 'not_found', 'Amenity not found');
  }

  if (catalog.billing_model !== 'per_use') {
    throw new AmenityRuleError(400, 'invalid_model', 'Usage logging only applies to per-use items');
  }

  const hasReadings =
    input.previous_reading !== undefined &&
    input.previous_reading !== null &&
    input.current_reading !== undefined &&
    input.current_reading !== null;

  let quantity = Number(input.quantity ?? 0);

  if (hasReadings) {
    if (
      Number(input.previous_reading) < 0 ||
      Number(input.current_reading) <= Number(input.previous_reading)
    ) {
      throw new AmenityRuleError(
        400,
        'invalid_readings',
        'Current meter reading must be greater than previous reading'
      );
    }

    quantity = roundMoney(Number(input.current_reading) - Number(input.previous_reading));
  }

  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new AmenityRuleError(400, 'invalid_quantity', 'Quantity must be greater than zero');
  }

  const today = manilaToday();
  const usageDate = input.usage_date ?? today;
  const dueDate = input.due_date ?? addDays(today, 3);
  const unitPrice = roundMoney(Number(catalog.price ?? 0));
  const totalAmount = roundMoney(quantity * unitPrice);
  const readingNote = hasReadings
    ? ` (${input.previous_reading}→${input.current_reading} ${catalog.unit_label})`
    : '';
  const description = `${catalog.name} · ${quantity} ${catalog.unit_label}${readingNote}`;
  const createdIds: number[] = [];

  for (const applicationId of [...new Set(input.application_ids)]) {
    const tenancy = await findConfirmedTenancyByApplication(db, applicationId, propertyId);

    if (!tenancy) {
      throw new AmenityRuleError(404, 'tenancy_not_found', 'Active confirmed tenancy not found');
    }

    const logInsert = await db
      .prepare(
        `
          INSERT INTO amenity_usage_logs (
            paid_amenity_id, application_id, property_id, boarder_id,
            status, quantity, unit_price_snapshot, previous_reading, current_reading,
            total_amount, usage_date, notes, logged_by, reviewed_by, reviewed_at,
            created_at, updated_at
          )
          VALUES (?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `
      )
      .bind(
        amenityId,
        applicationId,
        propertyId,
        tenancy.boarder_id,
        quantity,
        unitPrice,
        hasReadings ? roundMoney(Number(input.previous_reading)) : null,
        hasReadings ? roundMoney(Number(input.current_reading)) : null,
        totalAmount,
        usageDate,
        input.notes ?? null,
        landlordId,
        landlordId
      )
      .run();

    const logId = Number(logInsert.meta.last_row_id);

    if (totalAmount > 0) {
      const paymentId = await insertAmenityCharge(db, {
        boarderId: Number(tenancy.boarder_id),
        landlordId: Number(tenancy.landlord_id),
        roomId: Number(tenancy.room_id),
        propertyId,
        applicationId,
        amount: totalAmount,
        dueDate,
        description,
        createdBy: landlordId,
        paidAmenityId: amenityId,
        amenityUsageLogId: logId,
      });

      await db
        .prepare('UPDATE amenity_usage_logs SET payment_id = ? WHERE id = ?')
        .bind(paymentId, logId)
        .run();

      await insertNotification(db, {
        userId: Number(tenancy.boarder_id),
        type: 'bill_added',
        title: `Amenity charge: ${catalog.name}`,
        message: `${description} — ₱${totalAmount.toLocaleString()} due ${dueDate}.`,
        metadata: { payment_id: paymentId, amenity_usage_log_id: logId, amount: totalAmount },
      });
    }

    createdIds.push(logId);
  }

  return await listUsageLogs(
    db,
    `ul.id IN (${createdIds.map(() => '?').join(', ')})`,
    createdIds,
    today
  );
}

export async function reviewAmenityUsage(
  db: D1Database,
  logId: number,
  landlordId: number,
  decision: 'approve' | 'reject',
  opts: { due_date?: string | null; reason?: string | null }
): Promise<AmenityUsageLogDto> {
  const row = await db
    .prepare(
      `
        SELECT ul.*, pa.name AS amenity_name, pa.unit_label AS unit_label
        FROM amenity_usage_logs ul
        JOIN paid_amenities pa ON ul.paid_amenity_id = pa.id
        WHERE ul.id = ?
      `
    )
    .bind(logId)
    .first<UsageLogRow & { application_id: number; boarder_id: number; property_id: number }>();

  if (!row || !(await findLandlordOwnedProperty(db, Number(row.property_id), landlordId))) {
    throw new AmenityRuleError(404, 'not_found', 'Usage request not found');
  }

  if (row.status !== 'pending_approval') {
    throw new AmenityRuleError(409, 'already_reviewed', 'Usage request has already been reviewed');
  }

  const today = manilaToday();

  if (decision === 'reject') {
    await db
      .prepare(
        `
          UPDATE amenity_usage_logs
          SET status = 'rejected',
              rejection_reason = ?,
              reviewed_by = ?,
              reviewed_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `
      )
      .bind(opts.reason || null, landlordId, logId)
      .run();

    await insertNotification(db, {
      userId: Number(row.boarder_id),
      type: 'amenity_rejected',
      title: `Usage request declined: ${row.amenity_name}`,
      message: opts.reason
        ? `Your ${row.amenity_name} request was declined: ${opts.reason}`
        : `Your ${row.amenity_name} request was declined by your landlord.`,
      metadata: { amenity_usage_log_id: logId },
    });
  } else {
    const tenancy = await findConfirmedTenancyByApplication(db, Number(row.application_id));

    if (!tenancy) {
      throw new AmenityRuleError(409, 'tenancy_inactive', 'Tenancy is no longer active');
    }

    const total = roundMoney(Number(row.total_amount));
    const dueDate = opts.due_date ?? addDays(today, 3);
    const description = `${row.amenity_name} · ${Number(row.quantity)} ${row.unit_label}`;
    let paymentId: number | null = null;

    if (total > 0) {
      paymentId = await insertAmenityCharge(db, {
        boarderId: Number(tenancy.boarder_id),
        landlordId: Number(tenancy.landlord_id),
        roomId: Number(tenancy.room_id),
        propertyId: Number(tenancy.property_id),
        applicationId: Number(tenancy.application_id),
        amount: total,
        dueDate,
        description,
        createdBy: landlordId,
        paidAmenityId: Number(row.paid_amenity_id),
        amenityUsageLogId: logId,
      });

      await insertNotification(db, {
        userId: Number(tenancy.boarder_id),
        type: 'bill_added',
        title: `Amenity usage confirmed: ${row.amenity_name}`,
        message: `${description} — ₱${total.toLocaleString()} due ${dueDate}.`,
        metadata: { payment_id: paymentId, amenity_usage_log_id: logId, amount: total },
      });
    }

    await db
      .prepare(
        `
          UPDATE amenity_usage_logs
          SET status = 'posted',
              payment_id = ?,
              reviewed_by = ?,
              reviewed_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `
      )
      .bind(paymentId, landlordId, logId)
      .run();
  }

  const rows = await listUsageLogs(db, 'ul.id = ?', [logId], today);

  return rows[0];
}

export async function requestBoarderAmenityUsage(
  db: D1Database,
  amenityId: number,
  boarderId: number,
  input: { quantity: number; usage_date?: string | null; notes?: string | null }
): Promise<AmenityUsageLogDto> {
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

  if (Number(catalog.allow_boarder_request) !== 1 || catalog.billing_model !== 'per_use') {
    throw new AmenityRuleError(
      400,
      'invalid_request',
      'Cannot submit usage request for this amenity'
    );
  }

  const quantity = roundMoney(input.quantity);

  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new AmenityRuleError(400, 'invalid_quantity', 'Quantity must be greater than zero');
  }

  const today = manilaToday();
  const unitPrice = roundMoney(Number(catalog.price ?? 0));
  const total = roundMoney(quantity * unitPrice);
  const insert = await db
    .prepare(
      `
        INSERT INTO amenity_usage_logs (
          paid_amenity_id, application_id, property_id, boarder_id,
          status, quantity, unit_price_snapshot, total_amount, usage_date,
          notes, logged_by, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, 'pending_approval', ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `
    )
    .bind(
      amenityId,
      tenancy.application_id,
      tenancy.property_id,
      boarderId,
      quantity,
      unitPrice,
      total,
      input.usage_date ?? today,
      input.notes ?? null,
      boarderId
    )
    .run();

  const logId = Number(insert.meta.last_row_id);

  await insertNotification(db, {
    userId: Number(tenancy.landlord_id),
    type: 'amenity_usage_request',
    title: `Usage request: ${catalog.name}`,
    message: `${tenancy.boarder_name} requested ${quantity} ${catalog.unit_label} of ${
      catalog.name
    } (₱${total.toLocaleString()}).`,
    metadata: { amenity_usage_log_id: logId, property_id: Number(tenancy.property_id) },
  });

  const rows = await listUsageLogs(db, 'ul.id = ?', [logId], today);

  return rows[0];
}
