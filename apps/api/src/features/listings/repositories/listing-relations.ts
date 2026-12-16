export interface AmenityRow {
  property_id: number;
  amenity_name: string;
}

export interface PropertyPhotoRow {
  property_id: number;
  photo_url: string;
  is_cover: number;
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

function placeholders(length: number): string {
  return Array.from({ length }, () => '?').join(', ');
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
  db: D1Database,
  propertyIds: number[]
): Promise<Map<number, string[]>> {
  if (propertyIds.length === 0) {
    return new Map();
  }

  const result = await db
    .prepare(
      `
        SELECT property_id, amenity_name
        FROM amenities
        WHERE property_id IN (${placeholders(propertyIds.length)})
        ORDER BY amenity_name ASC
      `
    )
    .bind(...propertyIds)
    .all<AmenityRow>();

  const groups = groupRows(result.results ?? [], row => Number(row.property_id));
  return new Map(
    Array.from(groups.entries()).map(([propertyId, rows]) => [
      propertyId,
      rows.map(row => row.amenity_name),
    ])
  );
}

export async function listPropertyPhotos(
  db: D1Database,
  propertyIds: number[]
): Promise<Map<number, PropertyPhotoRow[]>> {
  if (propertyIds.length === 0) {
    return new Map();
  }

  const result = await db
    .prepare(
      `
        SELECT property_id, photo_url, is_cover
        FROM property_photos
        WHERE property_id IN (${placeholders(propertyIds.length)})
        ORDER BY property_id ASC, display_order ASC, id ASC
      `
    )
    .bind(...propertyIds)
    .all<PropertyPhotoRow>();

  return groupRows(result.results ?? [], row => Number(row.property_id));
}

export async function listRooms(db: D1Database, propertyIds: number[]): Promise<RoomRow[]> {
  if (propertyIds.length === 0) {
    return [];
  }

  const result = await db
    .prepare(
      `
        SELECT
          property_id,
          id,
          room_number,
          room_type,
          floor_number,
          capacity,
          occupied,
          deposit,
          advance_payment,
          description,
          size,
          status,
          price as room_price,
          title
        FROM rooms
        WHERE property_id IN (${placeholders(propertyIds.length)})
          AND deleted_at IS NULL
        ORDER BY property_id ASC, room_number ASC
      `
    )
    .bind(...propertyIds)
    .all<RoomRow>();

  return result.results ?? [];
}

export async function listRoomPhotos(
  db: D1Database,
  roomIds: number[]
): Promise<Map<number, string[]>> {
  if (roomIds.length === 0) {
    return new Map();
  }

  const result = await db
    .prepare(
      `
        SELECT room_id, photo_url
        FROM room_photos
        WHERE room_id IN (${placeholders(roomIds.length)})
        ORDER BY room_id ASC, display_order ASC, id ASC
      `
    )
    .bind(...roomIds)
    .all<RoomPhotoRow>();

  const groups = groupRows(result.results ?? [], row => Number(row.room_id));
  return new Map(
    Array.from(groups.entries()).map(([roomId, rows]) => [roomId, rows.map(row => row.photo_url)])
  );
}
