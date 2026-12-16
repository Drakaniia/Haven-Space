import { sql, type SQL } from 'drizzle-orm';

import { properties } from '../../../db';

/**
 * Drizzle SQL condition that is true when a property is owned by `landlordId`
 * or has an active shared-access row in `property_access`.
 */
export function accessiblePropertyCondition(landlordId: number, propertyAlias?: string): SQL {
  if (propertyAlias) {
    const ownerCol = sql.raw(`${propertyAlias}.landlord_id`);
    const idCol = sql.raw(`${propertyAlias}.id`);
    return sql`(
      ${ownerCol} = ${landlordId}
      OR ${idCol} IN (
        SELECT pa.property_id
        FROM property_access pa
        WHERE pa.landlord_id = ${landlordId} AND pa.removed_at IS NULL
      )
    )`;
  }

  return sql`(
    ${properties.landlord_id} = ${landlordId}
    OR ${properties.id} IN (
      SELECT pa.property_id
      FROM property_access pa
      WHERE pa.landlord_id = ${landlordId} AND pa.removed_at IS NULL
    )
  )`;
}

export function requireInsertedId(row: { id: number } | undefined, label: string): number {
  const id = Number(row?.id);

  if (!Number.isFinite(id) || id <= 0) {
    throw new Error(`${label} insert did not return an ID`);
  }

  return id;
}
