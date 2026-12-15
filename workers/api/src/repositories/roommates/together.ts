/**
 * Find a Room Together (issue #101): rooms two connected roommates can share,
 * and the room proposals they agree on before linked applications exist.
 */

export interface PairRoomRow {
  room_id: number;
  room_title: string | null;
  room_number: string | null;
  room_type: string | null;
  price: number;
  capacity: number;
  occupied: number;
  property_id: number;
  property_title: string;
  landlord_id: number;
  gender_preference: string;
  city: string | null;
  cover_photo: string | null;
}

export interface RoomProposalRow {
  id: number;
  connection_id: number;
  room_id: number;
  proposed_by: number;
  message: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  responded_at: string | null;
  created_at: string;
}

export interface RoomProposalListRow extends RoomProposalRow, Omit<PairRoomRow, 'room_id'> {}

/**
 * A room takes the pair only if its listing is public, the room is open, two
 * slots are free and the property's gender rule admits both people.
 * Binds: gender A, gender B.
 */
const pairRoomWhere = `
  r.deleted_at IS NULL
  AND p.deleted_at IS NULL
  AND p.listing_moderation_status = 'published'
  AND p.status IN ('available', 'active')
  AND COALESCE(r.status, 'available') NOT IN ('maintenance', 'occupied', 'full')
  AND r.capacity - COALESCE(r.occupied, 0) >= 2
  AND (p.gender_preference NOT IN ('male', 'female') OR p.gender_preference = ?)
  AND (p.gender_preference NOT IN ('male', 'female') OR p.gender_preference = ?)
`;

const pairRoomColumns = `
  r.id AS room_id, r.title AS room_title, r.room_number, r.room_type, r.price,
  r.capacity, COALESCE(r.occupied, 0) AS occupied,
  p.id AS property_id, p.title AS property_title, p.landlord_id, p.gender_preference,
  a.city,
  (
    SELECT photo_url FROM property_photos pp
    WHERE pp.property_id = p.id
    ORDER BY pp.is_cover DESC, pp.display_order ASC, pp.id ASC
    LIMIT 1
  ) AS cover_photo
`;

const pairRoomFrom = `
  FROM rooms r
  JOIN properties p ON p.id = r.property_id
  LEFT JOIN addresses a ON a.id = p.address_id
`;

/**
 * Rooms for the pair, best fit first: in one of their preferred cities, then
 * within both budgets, then cheapest.
 */
export async function listRoomsForPair(
  db: D1Database,
  input: {
    genders: [string, string];
    cities: string[];
    maxPrice: number;
    city: string | null;
  }
): Promise<PairRoomRow[]> {
  const cities = input.cities.map(city => city.trim().toLowerCase());
  const binds: unknown[] = [...input.genders];
  let cityFilter = '';

  if (input.city) {
    cityFilter = 'AND lower(a.city) = ?';
    binds.push(input.city.trim().toLowerCase());
  }

  const result = await db
    .prepare(
      `
        SELECT ${pairRoomColumns}
        ${pairRoomFrom}
        WHERE ${pairRoomWhere} ${cityFilter}
        ORDER BY
          CASE WHEN lower(COALESCE(a.city, '')) IN (${cities.map(() => '?').join(', ')}) THEN 0 ELSE 1 END,
          CASE WHEN r.price <= ? THEN 0 ELSE 1 END,
          r.price ASC,
          r.id ASC
        LIMIT 50
      `
    )
    .bind(...binds, ...cities, input.maxPrice)
    .all<PairRoomRow>();

  return result.results ?? [];
}

/** The room only if it still fits the pair right now (proposal and acceptance gate). */
export async function findRoomForPair(
  db: D1Database,
  roomId: number,
  genders: [string, string]
): Promise<PairRoomRow | null> {
  return await db
    .prepare(`SELECT ${pairRoomColumns} ${pairRoomFrom} WHERE r.id = ? AND ${pairRoomWhere}`)
    .bind(roomId, ...genders)
    .first<PairRoomRow>();
}

export async function insertRoomProposal(
  db: D1Database,
  input: { connectionId: number; roomId: number; proposedBy: number; message: string }
): Promise<number> {
  const result = await db
    .prepare(
      `
        INSERT INTO roommate_room_proposals (connection_id, room_id, proposed_by, message)
        VALUES (?, ?, ?, ?)
      `
    )
    .bind(input.connectionId, input.roomId, input.proposedBy, input.message)
    .run();

  return Number(result.meta.last_row_id);
}

export async function findPendingProposalForRoom(
  db: D1Database,
  connectionId: number,
  roomId: number
): Promise<RoomProposalRow | null> {
  return await db
    .prepare(
      `
        SELECT * FROM roommate_room_proposals
        WHERE connection_id = ? AND room_id = ? AND status = 'pending'
      `
    )
    .bind(connectionId, roomId)
    .first<RoomProposalRow>();
}

export async function findRoomProposal(
  db: D1Database,
  id: number
): Promise<RoomProposalRow | null> {
  return await db
    .prepare('SELECT * FROM roommate_room_proposals WHERE id = ?')
    .bind(id)
    .first<RoomProposalRow>();
}

export async function listRoomProposals(
  db: D1Database,
  connectionId: number
): Promise<RoomProposalListRow[]> {
  const result = await db
    .prepare(
      `
        SELECT rp.*, ${pairRoomColumns}
        FROM roommate_room_proposals rp
        JOIN rooms r ON r.id = rp.room_id
        JOIN properties p ON p.id = r.property_id
        LEFT JOIN addresses a ON a.id = p.address_id
        WHERE rp.connection_id = ?
        ORDER BY rp.status = 'pending' DESC, rp.id DESC
        LIMIT 50
      `
    )
    .bind(connectionId)
    .all<RoomProposalListRow>();

  return result.results ?? [];
}

/** Pending → declined/cancelled. False when the proposal was no longer pending. */
export async function closeRoomProposal(
  db: D1Database,
  id: number,
  status: 'declined' | 'cancelled'
): Promise<boolean> {
  const result = await db
    .prepare(
      `
        UPDATE roommate_room_proposals
        SET status = ?, responded_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
      `
    )
    .bind(status, id)
    .run();

  return Number(result.meta.changes ?? 0) > 0;
}
