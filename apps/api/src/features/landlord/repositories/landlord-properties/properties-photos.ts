import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';

import { amenities, propertyPhotos, type Database } from '../../../../db';
import type { LandlordAmenityRow, LandlordPhotoRow } from './properties-types.js';
import { groupRows, normalizePropertyPhoto } from './properties-helpers.js';

export async function listLandlordAmenities(
  db: Database,
  propertyIds: number[]
): Promise<Map<number, string[]>> {
  if (propertyIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      property_id: amenities.property_id,
      amenity_name: amenities.amenity_name,
    })
    .from(amenities)
    .where(inArray(amenities.property_id, propertyIds))
    .orderBy(asc(amenities.property_id), asc(amenities.amenity_name));

  const groups = groupRows(rows, (row: LandlordAmenityRow) => Number(row.property_id));

  return new Map(
    Array.from(groups.entries()).map(([propertyId, groupedRows]) => [
      propertyId,
      groupedRows.map(row => row.amenity_name),
    ])
  );
}

export async function listLandlordPhotos(
  db: Database,
  propertyIds: number[]
): Promise<Map<number, string[]>> {
  if (propertyIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      property_id: propertyPhotos.property_id,
      photo_url: propertyPhotos.photo_url,
      is_cover: propertyPhotos.is_cover,
    })
    .from(propertyPhotos)
    .where(inArray(propertyPhotos.property_id, propertyIds))
    .orderBy(
      asc(propertyPhotos.property_id),
      asc(propertyPhotos.display_order),
      asc(propertyPhotos.id)
    );

  const groups = groupRows(rows, (row: LandlordPhotoRow) => Number(row.property_id));

  return new Map(
    Array.from(groups.entries()).map(([propertyId, groupedRows]) => [
      propertyId,
      groupedRows.map(row => normalizePropertyPhoto(propertyId, row.photo_url)),
    ])
  );
}

/**
 * One cover URL per property — the `is_cover` row when present, else the first
 * photo by display order (the same rule `routes/rooms.ts` and
 * `routes/landlord/rooms.ts` already apply). Batched by property ids so list
 * surfaces pay one query, not one per row (`landlord-properties-card-layout` D21).
 */
export async function listPropertyCoverPhotos(
  db: Database,
  propertyIds: number[]
): Promise<Map<number, string>> {
  if (propertyIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      property_id: propertyPhotos.property_id,
      photo_url: propertyPhotos.photo_url,
      is_cover: propertyPhotos.is_cover,
    })
    .from(propertyPhotos)
    .where(inArray(propertyPhotos.property_id, propertyIds))
    .orderBy(
      asc(propertyPhotos.property_id),
      desc(propertyPhotos.is_cover),
      asc(propertyPhotos.display_order),
      asc(propertyPhotos.id)
    );

  const covers = new Map<number, string>();

  for (const row of rows) {
    const propertyId = Number(row.property_id);

    if (!covers.has(propertyId)) {
      covers.set(propertyId, normalizePropertyPhoto(propertyId, row.photo_url));
    }
  }

  return covers;
}

export async function createLandlordAmenity(
  db: Database,
  propertyId: number,
  amenityName: string
): Promise<void> {
  await db.insert(amenities).values({
    property_id: propertyId,
    amenity_name: amenityName,
  });
}

export async function getMaxPropertyPhotoDisplayOrder(
  db: Database,
  propertyId: number
): Promise<number> {
  const [row] = await db
    .select({
      max_order: sql<number>`COALESCE(MAX(${propertyPhotos.display_order}), -1)::int`,
    })
    .from(propertyPhotos)
    .where(eq(propertyPhotos.property_id, propertyId));

  return Number(row?.max_order ?? -1);
}

export async function createLandlordPropertyPhoto(
  db: Database,
  propertyId: number,
  photoUrl: string,
  isCover: boolean | number,
  displayOrder: number
): Promise<void> {
  await db.insert(propertyPhotos).values({
    property_id: propertyId,
    photo_url: photoUrl,
    is_cover: Boolean(isCover),
    display_order: displayOrder,
  });
}

export async function listLandlordPropertyPhotoUrls(
  db: Database,
  propertyId: number
): Promise<string[]> {
  const rows = await db
    .select({ photo_url: propertyPhotos.photo_url })
    .from(propertyPhotos)
    .where(eq(propertyPhotos.property_id, propertyId))
    .orderBy(asc(propertyPhotos.display_order), asc(propertyPhotos.id));

  return rows.map(row => row.photo_url);
}

export async function deleteLandlordPropertyPhotoByUrl(
  db: Database,
  propertyId: number,
  photoUrl: string
): Promise<void> {
  await db
    .delete(propertyPhotos)
    .where(and(eq(propertyPhotos.property_id, propertyId), eq(propertyPhotos.photo_url, photoUrl)));
}

export async function updateLandlordPropertyPhotoOrder(
  db: Database,
  propertyId: number,
  photoUrl: string,
  isCover: boolean | number,
  displayOrder: number
): Promise<void> {
  await db
    .update(propertyPhotos)
    .set({
      display_order: displayOrder,
      is_cover: Boolean(isCover),
    })
    .where(and(eq(propertyPhotos.property_id, propertyId), eq(propertyPhotos.photo_url, photoUrl)));
}

export async function deleteLandlordAmenities(db: Database, propertyId: number): Promise<void> {
  await db.delete(amenities).where(eq(amenities.property_id, propertyId));
}
