import { count, desc, eq, isNull } from 'drizzle-orm';

import { addresses, properties, type Database } from '../../../db';

export interface PopularLocationRow {
  city: string | null;
  province: string | null;
  property_count: number;
}

export async function listPopularLocations(
  db: Database,
  limit: number
): Promise<PopularLocationRow[]> {
  const propertyCount = count();

  return await db
    .select({
      city: addresses.city,
      province: addresses.province,
      property_count: propertyCount,
    })
    .from(properties)
    .innerJoin(addresses, eq(properties.address_id, addresses.id))
    .where(isNull(properties.deleted_at))
    .groupBy(addresses.city, addresses.province)
    .orderBy(desc(propertyCount))
    .limit(limit);
}
