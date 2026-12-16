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

export async function fetchRoomContext(db: D1Database): Promise<RoomListing[]> {
  const sql = `
    SELECT p.id AS property_id, p.title AS property_title, p.price,
           a.city, a.province, a.address_line_1,
           (SELECT COUNT(*) FROM rooms r
             WHERE r.property_id = p.id AND r.deleted_at IS NULL AND r.status = 'available'
           ) AS available_rooms
    FROM properties p
    LEFT JOIN addresses a ON a.id = p.address_id
    WHERE p.deleted_at IS NULL
      AND p.listing_moderation_status = 'published'
      -- Both axes (edit-listing-property-info D17/R13): answers must never mention
      -- a listing the landlord has unpublished or left as a draft.
      AND p.status IN ('available', 'active')
    ORDER BY p.price ASC
    LIMIT ${MAX_LISTINGS}
  `;

  try {
    const result = await db.prepare(sql).all<RoomListing>();
    return (result.results ?? []) as RoomListing[];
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
