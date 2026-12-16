import { and, eq, sql, type SQL } from 'drizzle-orm';

import { roommateRoomProposals, type Database } from '../../../db';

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
 */
function pairRoomWhere(genders: [string, string]): SQL {
  return sql`
    r.deleted_at IS NULL
    AND p.deleted_at IS NULL
    AND p.listing_moderation_status = 'published'
    AND p.status IN ('available', 'active')
    AND COALESCE(r.status, 'available') NOT IN ('maintenance', 'occupied', 'full')
    AND r.capacity - COALESCE(r.occupied, 0) >= 2
    AND (p.gender_preference NOT IN ('male', 'female') OR p.gender_preference = ${genders[0]})
    AND (p.gender_preference NOT IN ('male', 'female') OR p.gender_preference = ${genders[1]})
  `;
}

const pairRoomColumns = sql`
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

const pairRoomFrom = sql`
  FROM rooms r
  JOIN properties p ON p.id = r.property_id
  LEFT JOIN addresses a ON a.id = p.address_id
`;

/**
 * Rooms for the pair, best fit first: in one of their preferred cities, then
 * within both budgets, then cheapest.
 */
export async function listRoomsForPair(
  db: Database,
  input: {
    genders: [string, string];
    cities: string[];
    maxPrice: number;
    city: string | null;
  }
): Promise<PairRoomRow[]> {
  const cities = input.cities.map(city => city.trim().toLowerCase());
  const cityFilter = input.city
    ? sql`AND lower(a.city) = ${input.city.trim().toLowerCase()}`
    : sql``;
  const cityPriority =
    cities.length > 0
      ? sql`CASE WHEN lower(COALESCE(a.city, '')) IN (${sql.join(
          cities.map(c => sql`${c}`),
          sql`, `
        )}) THEN 0 ELSE 1 END`
      : sql`1`;

  const result = await db.execute(sql`
    SELECT ${pairRoomColumns}
    ${pairRoomFrom}
    WHERE ${pairRoomWhere(input.genders)} ${cityFilter}
    ORDER BY
      ${cityPriority},
      CASE WHEN r.price <= ${input.maxPrice} THEN 0 ELSE 1 END,
      r.price ASC,
      r.id ASC
    LIMIT 50
  `);

  return (result.rows as unknown as PairRoomRow[]) ?? [];
}

/** The room only if it still fits the pair right now (proposal and acceptance gate). */
export async function findRoomForPair(
  db: Database,
  roomId: number,
  genders: [string, string]
): Promise<PairRoomRow | null> {
  const result = await db.execute(sql`
    SELECT ${pairRoomColumns}
    ${pairRoomFrom}
    WHERE r.id = ${roomId} AND ${pairRoomWhere(genders)}
    LIMIT 1
  `);

  return (result.rows[0] as unknown as PairRoomRow | undefined) ?? null;
}

export async function insertRoomProposal(
  db: Database,
  input: { connectionId: number; roomId: number; proposedBy: number; message: string }
): Promise<number> {
  const [created] = await db
    .insert(roommateRoomProposals)
    .values({
      connection_id: input.connectionId,
      room_id: input.roomId,
      proposed_by: input.proposedBy,
      message: input.message,
    })
    .returning({ id: roommateRoomProposals.id });

  return Number(created?.id ?? 0);
}

export async function findPendingProposalForRoom(
  db: Database,
  connectionId: number,
  roomId: number
): Promise<RoomProposalRow | null> {
  const [row] = await db
    .select()
    .from(roommateRoomProposals)
    .where(
      and(
        eq(roommateRoomProposals.connection_id, connectionId),
        eq(roommateRoomProposals.room_id, roomId),
        eq(roommateRoomProposals.status, 'pending')
      )
    )
    .limit(1);

  return (row as RoomProposalRow | undefined) ?? null;
}

export async function findRoomProposal(db: Database, id: number): Promise<RoomProposalRow | null> {
  const [row] = await db
    .select()
    .from(roommateRoomProposals)
    .where(eq(roommateRoomProposals.id, id))
    .limit(1);

  return (row as RoomProposalRow | undefined) ?? null;
}

export async function listRoomProposals(
  db: Database,
  connectionId: number
): Promise<RoomProposalListRow[]> {
  const result = await db.execute(sql`
    SELECT rp.*, ${pairRoomColumns}
    FROM roommate_room_proposals rp
    JOIN rooms r ON r.id = rp.room_id
    JOIN properties p ON p.id = r.property_id
    LEFT JOIN addresses a ON a.id = p.address_id
    WHERE rp.connection_id = ${connectionId}
    ORDER BY (rp.status = 'pending') DESC, rp.id DESC
    LIMIT 50
  `);

  return (result.rows as unknown as RoomProposalListRow[]) ?? [];
}

/** Pending → declined/cancelled. False when the proposal was no longer pending. */
export async function closeRoomProposal(
  db: Database,
  id: number,
  status: 'declined' | 'cancelled'
): Promise<boolean> {
  const updated = await db
    .update(roommateRoomProposals)
    .set({
      status,
      responded_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(roommateRoomProposals.id, id), eq(roommateRoomProposals.status, 'pending')))
    .returning({ id: roommateRoomProposals.id });

  return updated.length > 0;
}
