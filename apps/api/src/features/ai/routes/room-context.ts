import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { addresses, properties, type Database } from '../../../db';

const MAX_LISTINGS = 6;

export interface RoomListing {
  property_id: number;
  property_title: string;
  price: number;
  city: string | null;
  province: string | null;
  address_line_1: string | null;
  available_rooms: number;
}

export async function fetchRoomContext(db: Database): Promise<RoomListing[]> {
  try {
    const rows = await db
      .select({
        property_id: properties.id,
        property_title: properties.title,
        price: properties.price,
        city: addresses.city,
        province: addresses.province,
        address_line_1: addresses.address_line_1,
        available_rooms: sql<number>`(SELECT COUNT(*)::int FROM rooms r WHERE r.property_id = ${properties.id} AND r.deleted_at IS NULL AND r.status = 'available')`,
      })
      .from(properties)
      .leftJoin(addresses, eq(addresses.id, properties.address_id))
      .where(
        and(
          isNull(properties.deleted_at),
          eq(properties.listing_moderation_status, 'published'),
          // Both axes (edit-listing-property-info D17/R13): answers must never mention
          // a listing the landlord has unpublished or left as a draft.
          inArray(properties.status, ['available', 'active'])
        )
      )
      .orderBy(asc(properties.price))
      .limit(MAX_LISTINGS);

    return rows;
  } catch {
    return [];
  }
}

export function formatRoomContext(listings: RoomListing[]): string {
  const lines = listings.map(
    (listing, index) =>
      `${index + 1}. ${listing.property_title} — ${listing.address_line_1 ?? listing.city ?? ''}${
        listing.city && listing.city !== listing.address_line_1 ? `, ${listing.city}` : ''
      }${listing.province ? `, ${listing.province}` : ''} — ₱${Number(
        listing.price
      ).toLocaleString()} — ${Number(listing.available_rooms) || 1} room(s) available`
  );
  return `Real listings currently available on Haven Space:\n${lines.join('\n')}`;
}
