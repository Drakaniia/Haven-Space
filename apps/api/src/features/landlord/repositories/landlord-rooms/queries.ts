import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';

import { properties, roomPhotos, rooms, type Database } from '../../../../db';
import { accessiblePropertyCondition } from '../../../property-access/repositories';
import type {
  LandlordRoomIdentityRow,
  LandlordRoomPhotoRow,
  LandlordRoomPropertyRow,
  LandlordRoomRow,
} from './types';

export async function findLandlordRoomProperty(
  db: Database,
  propertyId: number,
  landlordId: number
): Promise<LandlordRoomPropertyRow | null> {
  const [row] = await db
    .select({
      id: properties.id,
      title: properties.title,
      status: properties.status,
    })
    .from(properties)
    .where(
      and(
        eq(properties.id, propertyId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  return row ?? null;
}

export async function listLandlordManagedRooms(
  db: Database,
  propertyId: number,
  _landlordId: number
): Promise<LandlordRoomRow[]> {
  // Rooms are property-scoped: every landlord with access to the property sees
  // and manages all of its rooms (rooms.landlord_id is only the creator).
  const rows = await db
    .select()
    .from(rooms)
    .where(and(eq(rooms.property_id, propertyId), isNull(rooms.deleted_at)))
    .orderBy(asc(rooms.room_number), asc(rooms.id));

  return rows;
}

export async function getLandlordManagedRoom(
  db: Database,
  roomId: number,
  propertyId: number,
  _landlordId: number
): Promise<LandlordRoomRow | null> {
  const [row] = await db
    .select()
    .from(rooms)
    .where(and(eq(rooms.id, roomId), eq(rooms.property_id, propertyId), isNull(rooms.deleted_at)))
    .limit(1);

  return row ?? null;
}

export async function getLandlordManagedRoomById(
  db: Database,
  roomId: number
): Promise<LandlordRoomRow | null> {
  const [row] = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);

  return row ?? null;
}

export async function listLandlordRoomPhotos(
  db: Database,
  roomIds: number[]
): Promise<Map<number, LandlordRoomPhotoRow[]>> {
  if (roomIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      id: roomPhotos.id,
      room_id: roomPhotos.room_id,
      photo_url: roomPhotos.photo_url,
      is_cover: roomPhotos.is_cover,
      display_order: roomPhotos.display_order,
    })
    .from(roomPhotos)
    .where(inArray(roomPhotos.room_id, roomIds))
    .orderBy(asc(roomPhotos.room_id), desc(roomPhotos.is_cover), asc(roomPhotos.display_order));

  const groups = new Map<number, LandlordRoomPhotoRow[]>();

  for (const row of rows) {
    const roomId = Number(row.room_id);
    groups.set(roomId, [...(groups.get(roomId) ?? []), row]);
  }

  return groups;
}

export async function getLandlordRoomPhotoStats(
  db: Database,
  roomId: number
): Promise<{ photoCount: number; maxOrder: number }> {
  const [row] = await db
    .select({
      photo_count: sql<number>`COUNT(*)::int`,
      max_order: sql<number>`COALESCE(MAX(${roomPhotos.display_order}), -1)::int`,
    })
    .from(roomPhotos)
    .where(eq(roomPhotos.room_id, roomId));

  return {
    photoCount: Number(row?.photo_count ?? 0),
    maxOrder: Number(row?.max_order ?? -1),
  };
}

export async function findLandlordRoomPhoto(
  db: Database,
  roomId: number,
  photoId: number
): Promise<LandlordRoomPhotoRow | null> {
  const [row] = await db
    .select({
      id: roomPhotos.id,
      room_id: roomPhotos.room_id,
      photo_url: roomPhotos.photo_url,
      is_cover: roomPhotos.is_cover,
      display_order: roomPhotos.display_order,
    })
    .from(roomPhotos)
    .where(and(eq(roomPhotos.id, photoId), eq(roomPhotos.room_id, roomId)))
    .limit(1);

  return row ?? null;
}

export async function findNextLandlordRoomPhoto(
  db: Database,
  roomId: number
): Promise<{ id: number } | null> {
  const [row] = await db
    .select({ id: roomPhotos.id })
    .from(roomPhotos)
    .where(eq(roomPhotos.room_id, roomId))
    .orderBy(asc(roomPhotos.display_order), asc(roomPhotos.id))
    .limit(1);

  return row ?? null;
}

export async function findDuplicateLandlordRoomNumber(
  db: Database,
  propertyId: number,
  roomNumber: string,
  excludedRoomId?: number
): Promise<{ id: number } | null> {
  const conditions = [
    eq(rooms.property_id, propertyId),
    eq(rooms.room_number, roomNumber),
    isNull(rooms.deleted_at),
  ];

  if (excludedRoomId) {
    conditions.push(ne(rooms.id, excludedRoomId));
  }

  const [row] = await db
    .select({ id: rooms.id })
    .from(rooms)
    .where(and(...conditions))
    .limit(1);

  return row ?? null;
}

export async function findLandlordManagedRoomIdentity(
  db: Database,
  roomId: number,
  landlordId: number
): Promise<LandlordRoomIdentityRow | null> {
  // Room-id-only lookups (update/delete/photo ops) resolve the room's property
  // and require the caller to own it or hold active shared access.
  const [row] = await db
    .select({
      id: rooms.id,
      property_id: rooms.property_id,
      room_number: rooms.room_number,
    })
    .from(rooms)
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .where(
      and(
        eq(rooms.id, roomId),
        isNull(rooms.deleted_at),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  return row ?? null;
}
