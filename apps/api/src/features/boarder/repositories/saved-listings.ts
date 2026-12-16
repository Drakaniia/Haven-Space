import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';

import { addresses, properties, rooms, savedListings, users, type Database } from '../../../db';

export interface SavedListingRow {
  saved_listing_id: number;
  saved_at: string;
  property_id: number;
  property_title: string;
  property_description: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  property_price: number;
  property_status: string;
  cover_image: string | null;
  room_id: number | null;
  room_title: string | null;
  room_price: number | null;
  room_status: string | null;
  landlord_name: string | null;
  landlord_email: string | null;
}

export interface SavedListingStatusRow {
  id: number;
  saved_at: string;
}

export interface SaveablePropertyRow {
  id: number;
  title: string;
  status: string;
  listing_moderation_status: string;
}

export interface SaveableRoomRow {
  id: number;
  title: string | null;
  status: string | null;
}

export async function listSavedListingsForBoarder(
  db: Database,
  boarderId: number
): Promise<SavedListingRow[]> {
  return await db
    .select({
      saved_listing_id: savedListings.id,
      saved_at: savedListings.saved_at,
      property_id: properties.id,
      property_title: properties.title,
      property_description: properties.description,
      address: addresses.address_line_1,
      latitude: addresses.latitude,
      longitude: addresses.longitude,
      property_price: properties.price,
      property_status: properties.status,
      cover_image: sql<string | null>`(
        SELECT photo_url
        FROM property_photos
        WHERE property_id = ${properties.id}
          AND is_cover = true
        LIMIT 1
      )`,
      room_id: rooms.id,
      room_title: rooms.title,
      room_price: rooms.price,
      room_status: rooms.status,
      landlord_name: sql<string>`trim(${users.first_name} || ' ' || ${users.last_name})`,
      landlord_email: users.email,
    })
    .from(savedListings)
    .innerJoin(properties, eq(savedListings.property_id, properties.id))
    .innerJoin(addresses, eq(properties.address_id, addresses.id))
    .innerJoin(users, eq(properties.landlord_id, users.id))
    .leftJoin(rooms, eq(savedListings.room_id, rooms.id))
    .where(
      and(
        eq(savedListings.boarder_id, boarderId),
        isNull(savedListings.deleted_at),
        isNull(properties.deleted_at),
        // Available only (edit-listing-property-info D17/R13): a saved listing
        // the landlord has since unpublished or left as a draft must disappear.
        inArray(properties.status, ['available', 'active']),
        eq(properties.listing_moderation_status, 'published')
      )
    )
    .orderBy(desc(savedListings.saved_at));
}

export async function findSavedListingStatus(
  db: Database,
  boarderId: number,
  propertyId: number
): Promise<SavedListingStatusRow | null> {
  const [row] = await db
    .select({
      id: savedListings.id,
      saved_at: savedListings.saved_at,
    })
    .from(savedListings)
    .where(
      and(
        eq(savedListings.boarder_id, boarderId),
        eq(savedListings.property_id, propertyId),
        isNull(savedListings.deleted_at)
      )
    )
    .limit(1);

  return row ?? null;
}

export async function findSaveableProperty(
  db: Database,
  propertyId: number
): Promise<SaveablePropertyRow | null> {
  const [row] = await db
    .select({
      id: properties.id,
      title: properties.title,
      status: properties.status,
      listing_moderation_status: properties.listing_moderation_status,
    })
    .from(properties)
    .where(and(eq(properties.id, propertyId), isNull(properties.deleted_at)))
    .limit(1);

  return row ?? null;
}

export async function findRoomForProperty(
  db: Database,
  roomId: number,
  propertyId: number
): Promise<SaveableRoomRow | null> {
  const [row] = await db
    .select({
      id: rooms.id,
      title: rooms.title,
      status: rooms.status,
    })
    .from(rooms)
    .where(and(eq(rooms.id, roomId), eq(rooms.property_id, propertyId), isNull(rooms.deleted_at)))
    .limit(1);

  return row ?? null;
}

export async function createSavedListing(
  db: Database,
  boarderId: number,
  propertyId: number,
  roomId: number | null
): Promise<{ id: number; savedAt: string }> {
  const savedAt = new Date().toISOString().replace('T', ' ').slice(0, 19);

  // saved_listings carries UNIQUE(boarder_id, property_id) but deletes are soft
  // (deleted_at), so re-saving an unsaved listing must revive the old row — a
  // plain INSERT would violate the unique index and surface as a 500.
  const [revived] = await db
    .update(savedListings)
    .set({
      room_id: roomId,
      saved_at: savedAt,
      deleted_at: null,
    })
    .where(
      and(
        eq(savedListings.boarder_id, boarderId),
        eq(savedListings.property_id, propertyId),
        isNotNull(savedListings.deleted_at)
      )
    )
    .returning({ id: savedListings.id });

  if (revived) {
    return {
      id: Number(revived.id),
      savedAt,
    };
  }

  const [inserted] = await db
    .insert(savedListings)
    .values({
      boarder_id: boarderId,
      property_id: propertyId,
      room_id: roomId,
      saved_at: savedAt,
    })
    .returning({ id: savedListings.id });

  return {
    id: Number(inserted?.id ?? 0),
    savedAt,
  };
}

export async function softDeleteSavedListing(
  db: Database,
  boarderId: number,
  propertyId: number
): Promise<void> {
  await db
    .update(savedListings)
    .set({
      deleted_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
    })
    .where(
      and(
        eq(savedListings.boarder_id, boarderId),
        eq(savedListings.property_id, propertyId),
        isNull(savedListings.deleted_at)
      )
    );
}
