import { accessiblePropertyClause } from '../../property-access/repositories/helpers';
import { DEFAULT_GRACE_DAYS, roundMoney } from './helpers';
import type { PropertyBillingSettings } from '@haven-space/contracts/payments';

interface BillingSettingsRow {
  id: number;
  late_fee_amount: number | string;
  late_fee_grace_days: number | string;
  late_fee_enabled: number | string | null;
  late_fee_type: string | null;
  late_fee_percent: number | string | null;
  electricity_cost: number | string;
  water_cost: number | string;
  internet_cost: number | string;
}

const ACCESS_SCOPED_PROPERTY = `(
  ${accessiblePropertyClause()}
)`;

export async function findPropertyBillingSettings(
  db: D1Database,
  propertyId: number,
  landlordId: number
): Promise<PropertyBillingSettings | null> {
  const row = await db
    .prepare(
      `
        SELECT
          id, late_fee_amount, late_fee_grace_days, late_fee_enabled,
          late_fee_type, late_fee_percent, electricity_cost, water_cost, internet_cost
        FROM properties
        WHERE id = ?
          AND deleted_at IS NULL
          AND ${ACCESS_SCOPED_PROPERTY}
      `
    )
    .bind(propertyId, landlordId, landlordId)
    .first<BillingSettingsRow>();

  if (!row) {
    return null;
  }

  return {
    property_id: Number(row.id),
    late_fee_amount: roundMoney(Number(row.late_fee_amount ?? 0)),
    late_fee_grace_days: Number(row.late_fee_grace_days ?? DEFAULT_GRACE_DAYS),
    late_fee_enabled: Number(row.late_fee_enabled ?? 1) === 1 ? 1 : 0,
    late_fee_type: row.late_fee_type === 'percent' ? 'percent' : 'fixed',
    late_fee_percent: Number(row.late_fee_percent ?? 0),
    electricity_cost: roundMoney(Number(row.electricity_cost ?? 0)),
    water_cost: roundMoney(Number(row.water_cost ?? 0)),
    internet_cost: roundMoney(Number(row.internet_cost ?? 0)),
  };
}

export async function updatePropertyBillingSettings(
  db: D1Database,
  propertyId: number,
  landlordId: number,
  input: Partial<Omit<PropertyBillingSettings, 'property_id'>>
): Promise<number> {
  const result = await db
    .prepare(
      `
        UPDATE properties
        SET late_fee_amount = COALESCE(?, late_fee_amount),
            late_fee_grace_days = COALESCE(?, late_fee_grace_days),
            late_fee_enabled = COALESCE(?, late_fee_enabled),
            late_fee_type = COALESCE(?, late_fee_type),
            late_fee_percent = COALESCE(?, late_fee_percent),
            electricity_cost = COALESCE(?, electricity_cost),
            water_cost = COALESCE(?, water_cost),
            internet_cost = COALESCE(?, internet_cost),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND deleted_at IS NULL
          AND ${ACCESS_SCOPED_PROPERTY}
      `
    )
    .bind(
      input.late_fee_amount ?? null,
      input.late_fee_grace_days ?? null,
      input.late_fee_enabled === undefined ? null : input.late_fee_enabled ? 1 : 0,
      input.late_fee_type ?? null,
      input.late_fee_percent ?? null,
      input.electricity_cost ?? null,
      input.water_cost ?? null,
      input.internet_cost ?? null,
      propertyId,
      landlordId,
      landlordId
    )
    .run();

  return Number(result.meta.changes ?? 0);
}
