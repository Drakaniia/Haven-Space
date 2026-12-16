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
  db: D1Database,
  propertyId: number,
  limit: number
): Promise<SimilarPropertyRow[] | null> {
  const currentProperty = await db
    .prepare(
      `
        SELECT
          p.price,
          a.city,
          a.province,
          p.landlord_id
        FROM properties p
        LEFT JOIN addresses a ON p.address_id = a.id
        WHERE p.id = ?
          AND p.deleted_at IS NULL
          AND p.listing_moderation_status = 'published'
          AND p.status IN ('available', 'active')
        LIMIT 1
      `
    )
    .bind(propertyId)
    .first<SimilarPropertyReferenceRow>();

  if (!currentProperty) {
    return null;
  }

  const price = Number(currentProperty.price);
  const minPrice = price * 0.4;
  const maxPrice = price * 2.5;

  const result = await db
    .prepare(
      `
        SELECT
          p.id,
          p.title,
          p.description,
          p.price,
          a.address_line_1 as address,
          a.city,
          a.province,
          0 as rating,
          0 as review_count,
          (
            SELECT photo_url
            FROM property_photos
            WHERE property_id = p.id
              AND is_cover = 1
            LIMIT 1
          ) as cover_image
        FROM properties p
        LEFT JOIN addresses a ON p.address_id = a.id
        WHERE p.id != ?
          AND p.deleted_at IS NULL
          AND p.listing_moderation_status = 'published'
          AND p.status IN ('available', 'active')
          AND p.price BETWEEN ? AND ?
          AND (
            a.city = ? OR
            a.province = ?
          )
        ORDER BY
          CASE WHEN a.city = ? THEN 0 ELSE 1 END,
          rating DESC,
          ABS(p.price - ?) ASC
        LIMIT ?
      `
    )
    .bind(
      propertyId,
      minPrice,
      maxPrice,
      currentProperty.city,
      currentProperty.province,
      currentProperty.city,
      price,
      limit
    )
    .all<SimilarPropertyRow>();

  return result.results ?? [];
}
