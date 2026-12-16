import { and, eq, isNull, sql } from 'drizzle-orm';

import { properties, type Database } from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { DEFAULT_GRACE_DAYS, roundMoney } from './helpers';
import type { PropertyBillingSettings } from '@haven-space/contracts/payments';

export async function findPropertyBillingSettings(
  db: Database,
  propertyId: number,
  landlordId: number
): Promise<PropertyBillingSettings | null> {
  const [row] = await db
    .select({
      id: properties.id,
      late_fee_amount: properties.late_fee_amount,
      late_fee_grace_days: properties.late_fee_grace_days,
      late_fee_enabled: properties.late_fee_enabled,
      late_fee_type: properties.late_fee_type,
      late_fee_percent: properties.late_fee_percent,
      electricity_cost: properties.electricity_cost,
      water_cost: properties.water_cost,
      internet_cost: properties.internet_cost,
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

  if (!row) {
    return null;
  }

  return {
    property_id: Number(row.id),
    late_fee_amount: roundMoney(Number(row.late_fee_amount ?? 0)),
    late_fee_grace_days: Number(row.late_fee_grace_days ?? DEFAULT_GRACE_DAYS),
    late_fee_enabled: row.late_fee_enabled ? 1 : 0,
    late_fee_type: row.late_fee_type === 'percent' ? 'percent' : 'fixed',
    late_fee_percent: Number(row.late_fee_percent ?? 0),
    electricity_cost: roundMoney(Number(row.electricity_cost ?? 0)),
    water_cost: roundMoney(Number(row.water_cost ?? 0)),
    internet_cost: roundMoney(Number(row.internet_cost ?? 0)),
  };
}

export async function updatePropertyBillingSettings(
  db: Database,
  propertyId: number,
  landlordId: number,
  input: Partial<Omit<PropertyBillingSettings, 'property_id'>>
): Promise<number> {
  const updates: Record<string, unknown> = {
    updated_at: sql`CURRENT_TIMESTAMP`,
  };

  if (input.late_fee_amount !== undefined) updates.late_fee_amount = input.late_fee_amount;
  if (input.late_fee_grace_days !== undefined)
    updates.late_fee_grace_days = input.late_fee_grace_days;
  if (input.late_fee_enabled !== undefined)
    updates.late_fee_enabled = Boolean(input.late_fee_enabled);
  if (input.late_fee_type !== undefined) updates.late_fee_type = input.late_fee_type;
  if (input.late_fee_percent !== undefined) updates.late_fee_percent = input.late_fee_percent;
  if (input.electricity_cost !== undefined) updates.electricity_cost = input.electricity_cost;
  if (input.water_cost !== undefined) updates.water_cost = input.water_cost;
  if (input.internet_cost !== undefined) updates.internet_cost = input.internet_cost;

  const rows = await db
    .update(properties)
    .set(updates)
    .where(
      and(
        eq(properties.id, propertyId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .returning({ id: properties.id });

  return rows.length;
}
