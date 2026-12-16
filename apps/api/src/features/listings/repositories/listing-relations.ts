import { and, asc, inArray, isNull } from 'drizzle-orm';

import { amenities, propertyPhotos, roomPhotos, rooms, type Database } from '../../../db';

export interface AmenityRow {
  property_id: number;
  amenity_name: string;
}

export interface PropertyPhotoRow {
  property_id: number;
  photo_url: string;
  is_cover: boolean;
}

export interface RoomRow {
  property_id: number;
  id: number;
  room_number: string | null;
  room_type: string | null;
  floor_number?: string | null;
  deposit?: number | null;
  advance_payment?: number | null;
  capacity: number | null;
  occupied?: number | null;
  status: string | null;
  room_price: number | null;
  title: string | null;
  description?: string | null;
  size?: number | null;
}

export interface RoomPhotoRow {
  room_id: number;
  photo_url: string;
}

export function groupRows<Row, Key extends string | number>(
  rows: Row[],
  keyForRow: (row: Row) => Key
): Map<Key, Row[]> {
  const groups = new Map<Key, Row[]>();

  for (const row of rows) {
    const key = keyForRow(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  return groups;
}

export async function listAmenities(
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
    .orderBy(asc(amenities.amenity_name));

  const groups = groupRows(rows, row => Number(row.property_id));
  return new Map(
    Array.from(groups.entries()).map(([propertyId, grouped]) => [
      propertyId,
      grouped.map(row => row.amenity_name),
    ])
  );
}

export async function listPropertyPhotos(
  db: Database,
  propertyIds: number[]
): Promise<Map<number, PropertyPhotoRow[]>> {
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

  return groupRows(rows, row => Number(row.property_id));
}

export async function listRooms(db: Database, propertyIds: number[]): Promise<RoomRow[]> {
  if (propertyIds.length === 0) {
    return [];
  }

  return await db
    .select({
      property_id: rooms.property_id,
      id: rooms.id,
      room_number: rooms.room_number,
      room_type: rooms.room_type,
      floor_number: rooms.floor_number,
      capacity: rooms.capacity,
      occupied: rooms.occupied,
      deposit: rooms.deposit,
      advance_payment: rooms.advance_payment,
      description: rooms.description,
      size: rooms.size,
      status: rooms.status,
      room_price: rooms.price,
      title: rooms.title,
    })
    .from(rooms)
    .where(and(inArray(rooms.property_id, propertyIds), isNull(rooms.deleted_at)))
    .orderBy(asc(rooms.property_id), asc(rooms.room_number));
}

export async function listRoomPhotos(
  db: Database,
  roomIds: number[]
): Promise<Map<number, string[]>> {
  if (roomIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      room_id: roomPhotos.room_id,
      photo_url: roomPhotos.photo_url,
    })
    .from(roomPhotos)
    .where(inArray(roomPhotos.room_id, roomIds))
    .orderBy(asc(roomPhotos.room_id), asc(roomPhotos.display_order), asc(roomPhotos.id));

  const groups = groupRows(rows, row => Number(row.room_id));
  return new Map(
    Array.from(groups.entries()).map(([roomId, grouped]) => [
      roomId,
      grouped.map(row => row.photo_url),
    ])
  );
}
