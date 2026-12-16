import { eq, sql } from 'drizzle-orm';

import { roomPhotos, rooms, type Database } from '../../../../db';
import { requireInsertedId } from '../../../property-access/repositories';
import type { CreateLandlordManagedRoomInput, UpdateLandlordManagedRoomInput } from './types';

export async function createLandlordRoomPhoto(
  db: Database,
  roomId: number,
  photoUrl: string,
  isCover: boolean | number,
  displayOrder: number
): Promise<number> {
  const [row] = await db
    .insert(roomPhotos)
    .values({
      room_id: roomId,
      photo_url: photoUrl,
      is_cover: Boolean(isCover),
      display_order: displayOrder,
    })
    .returning({ id: roomPhotos.id });

  return requireInsertedId(row, 'Room photo');
}

export async function clearLandlordRoomCover(db: Database, roomId: number): Promise<void> {
  await db.update(roomPhotos).set({ is_cover: false }).where(eq(roomPhotos.room_id, roomId));
}

export async function setLandlordRoomPhotoCover(db: Database, photoId: number): Promise<void> {
  await db.update(roomPhotos).set({ is_cover: true }).where(eq(roomPhotos.id, photoId));
}

export async function deleteLandlordRoomPhoto(db: Database, photoId: number): Promise<void> {
  await db.delete(roomPhotos).where(eq(roomPhotos.id, photoId));
}

export async function createLandlordManagedRoom(
  db: Database,
  input: CreateLandlordManagedRoomInput
): Promise<number> {
  const [row] = await db
    .insert(rooms)
    .values({
      property_id: input.propertyId,
      landlord_id: input.landlordId,
      title: input.roomNumber,
      room_number: input.roomNumber,
      room_type: input.roomType,
      floor_number: input.floorNumber ?? null,
      price: input.price,
      deposit: input.deposit,
      advance_payment: input.advancePayment ?? null,
      status: input.status,
      capacity: input.capacity,
      occupied: input.occupied ?? 0,
      description: input.description,
      size: input.size,
    })
    .returning({ id: rooms.id });

  return requireInsertedId(row, 'Room');
}

export async function updateLandlordManagedRoom(
  db: Database,
  roomId: number,
  input: UpdateLandlordManagedRoomInput
): Promise<void> {
  const fields = [
    'room_number',
    'room_type',
    'floor_number',
    'price',
    'deposit',
    'advance_payment',
    'status',
    'capacity',
    'occupied',
    'description',
    'size',
  ] as const;
  const patch: Record<string, unknown> = {
    updated_at: sql`NOW()`,
  };

  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(input, field)) {
      patch[field] = input[field];
    }
  }

  await db.update(rooms).set(patch).where(eq(rooms.id, roomId));
}

export async function softDeleteLandlordManagedRoom(db: Database, roomId: number): Promise<void> {
  await db
    .update(rooms)
    .set({
      deleted_at: sql`NOW()`,
      status: 'deleted',
    })
    .where(eq(rooms.id, roomId));
}
