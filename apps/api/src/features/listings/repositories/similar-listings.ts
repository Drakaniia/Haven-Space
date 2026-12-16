import { and, between, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';

import { addresses, properties, type Database } from '../../../db';

export interface SimilarPropertyReferenceRow {
  price: number;
  city: string | null;
  province: string | null;
  landlord_id: number;
}

export interface SimilarPropertyRow {
  id: number;
  title: string;
  description: string | null;
  price: number;
  address: string | null;
  city: string | null;
  province: string | null;
  rating: number;
  review_count: number;
  cover_image: string | null;
}

export async function listSimilarPublicListings(
  db: Database,
  propertyId: number,
  limit: number
): Promise<SimilarPropertyRow[] | null> {
  const [currentProperty] = await db
    .select({
      price: properties.price,
      city: addresses.city,
      province: addresses.province,
      landlord_id: properties.landlord_id,
    })
    .from(properties)
    .leftJoin(addresses, eq(properties.address_id, addresses.id))
    .where(
      and(
        eq(properties.id, propertyId),
        isNull(properties.deleted_at),
        eq(properties.listing_moderation_status, 'published'),
        inArray(properties.status, ['available', 'active'])
      )
    )
    .limit(1);

  if (!currentProperty) {
    return null;
  }

  const price = Number(currentProperty.price);
  const minPrice = price * 0.4;
  const maxPrice = price * 2.5;

  const locationConditions: SQL[] = [];
  if (currentProperty.city !== null) {
    locationConditions.push(eq(addresses.city, currentProperty.city));
  }
  if (currentProperty.province !== null) {
    locationConditions.push(eq(addresses.province, currentProperty.province));
  }

  if (locationConditions.length === 0) {
    return [];
  }

  const cityPriority =
    currentProperty.city !== null
      ? sql`CASE WHEN ${addresses.city} = ${currentProperty.city} THEN 0 ELSE 1 END`
      : sql`1`;

  return await db
    .select({
      id: properties.id,
      title: properties.title,
      description: properties.description,
      price: properties.price,
      address: addresses.address_line_1,
      city: addresses.city,
      province: addresses.province,
      rating: sql<number>`0`,
      review_count: sql<number>`0`,
      cover_image: sql<string | null>`(
        SELECT photo_url
        FROM property_photos
        WHERE property_id = ${properties.id}
          AND is_cover = true
        LIMIT 1
      )`,
    })
    .from(properties)
    .leftJoin(addresses, eq(properties.address_id, addresses.id))
    .where(
      and(
        ne(properties.id, propertyId),
        isNull(properties.deleted_at),
        eq(properties.listing_moderation_status, 'published'),
        inArray(properties.status, ['available', 'active']),
        between(properties.price, minPrice, maxPrice),
        or(...locationConditions)
      )
    )
    .orderBy(cityPriority, sql`ABS(${properties.price} - ${price}) ASC`)
    .limit(limit);
}
