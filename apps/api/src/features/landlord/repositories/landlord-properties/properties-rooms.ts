import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { rooms, type Database } from '../../../../db';
import type { CreateLandlordRoomInput } from './properties-types.js';
import { requireInsertedId } from './properties-helpers.js';

export async function createLandlordRoom(
  db: Database,
  input: CreateLandlordRoomInput
): Promise<number> {
  const [row] = await db
    .insert(rooms)
    .values({
      property_id: input.propertyId,
      landlord_id: input.landlordId,
      title: input.title,
      price: input.price,
      description: input.description,
      deposit: input.deposit,
      advance_payment: input.advancePayment ?? null,
      floor_number: input.floorNumber ?? null,
      status: input.status ?? 'available',
      room_number: input.roomNumber,
      room_type: input.roomType,
      capacity: input.capacity,
      size: input.size ?? 0,
      occupied: input.occupied ?? 0,
    })
    .returning({ id: rooms.id });

  return requireInsertedId(row, 'Room');
}

export async function countLandlordRooms(db: Database, propertyId: number): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(rooms)
    .where(and(eq(rooms.property_id, propertyId), isNull(rooms.deleted_at)));

  return Number(row?.count ?? 0);
}

export async function listLandlordRoomIdsForRemoval(
  db: Database,
  propertyId: number,
  limit: number
): Promise<number[]> {
  if (limit <= 0) {
    return [];
  }

  const rows = await db
    .select({ id: rooms.id })
    .from(rooms)
    .where(and(eq(rooms.property_id, propertyId), isNull(rooms.deleted_at)))
    .orderBy(desc(rooms.id))
    .limit(limit);

  return rows.map(row => Number(row.id));
}

export async function softDeleteLandlordRoomsById(db: Database, roomIds: number[]): Promise<void> {
  if (roomIds.length === 0) {
    return;
  }

  await db
    .update(rooms)
    .set({ deleted_at: sql`NOW()` })
    .where(inArray(rooms.id, roomIds));
}

export async function updateLandlordActiveRooms(
  db: Database,
  propertyId: number,
  capacity: number,
  roomType: string,
  price: number
): Promise<void> {
  await db
    .update(rooms)
    .set({
      capacity,
      room_type: roomType,
      price,
      updated_at: sql`NOW()`,
    })
    .where(and(eq(rooms.property_id, propertyId), isNull(rooms.deleted_at)));
}
