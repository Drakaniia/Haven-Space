import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';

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

/** Distinct cities and provinces that have a browsable (published, open) listing. */
export async function listListingPlaces(db: Database): Promise<string[]> {
  const rows = await db
    .selectDistinct({ city: addresses.city, province: addresses.province })
    .from(properties)
    .innerJoin(addresses, eq(properties.address_id, addresses.id))
    .where(
      and(
        isNull(properties.deleted_at),
        eq(properties.listing_moderation_status, 'published'),
        inArray(properties.status, ['available', 'active'])
      )
    );

  const places = new Set<string>();
  for (const row of rows) {
    if (row.city?.trim()) places.add(row.city.trim());
    if (row.province?.trim()) places.add(row.province.trim());
  }
  return [...places];
}
