import { Hono, type Context } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { readJsonObject, type JsonRecord } from '../../../lib/validation';
import {
  createLandlordManagedRoom,
  findDuplicateLandlordRoomNumber,
  findLandlordManagedRoomIdentity,
  findLandlordRoomProperty,
  getLandlordManagedRoom,
  getLandlordManagedRoomById,
  listLandlordManagedRooms,
  listLandlordRoomPhotos,
  softDeleteLandlordManagedRoom,
  updateLandlordManagedRoom,
  type LandlordRoomPhotoRow,
  type LandlordRoomRow,
} from '../repositories/landlord-rooms';
import {
  floatValue,
  hasOwnBodyField,
  intValue,
  isPhpEmpty,
  parsePositiveInt,
  positiveIntValue,
  requireLandlord,
} from './shared';
const validRoomStatuses = new Set(['available', 'occupied', 'maintenance']);

const validRoomTypes = new Set([
  'apartment_unit',
  'bed_spacer',
  'dormitory',
  'double_room',
  'quad_room',
  'solo_room',
  'triple_room',
  'private',
  'shared',
  'dorm',
]);

const roomTypeError =
  'room_type must be one of: apartment_unit, bed_spacer, dormitory, double_room, quad_room, solo_room, triple_room';

const maxRoomCapacity = 10;

function normalizeRoomCreateStatus(value: unknown): string {
  const status = String(value ?? '');

  return validRoomStatuses.has(status) ? status : 'available';
}

/**
 * Maps a payload room type to the private/shared/dorm vocabulary. Legacy
 * `single` values (older clients, pre-0019 rows) map to `private`; anything else
 * unknown is rejected by the caller.
 */
function normalizeRoomType(value: unknown): string | null {
  const roomType = String(value ?? '')
    .trim()
    .toLowerCase();

  if (!roomType) {
    return null;
  }

  if (roomType === 'single') {
    return 'private';
  }

  return validRoomTypes.has(roomType) ? roomType : null;
}

function formatLandlordManagedRoom(room: LandlordRoomRow, photos: LandlordRoomPhotoRow[] = []) {
  const formattedPhotos = photos.map(photo => ({
    id: Number(photo.id),
    photo_url: photo.photo_url,
    is_cover: Boolean(photo.is_cover),
    display_order: Number(photo.display_order),
  }));
  const coverPhoto =
    formattedPhotos.find(photo => photo.is_cover)?.photo_url ??
    formattedPhotos[0]?.photo_url ??
    null;

  const capacity = Number(room.capacity ?? 1);
  const occupied = Math.max(0, Number(room.occupied ?? 0));

  return {
    id: Number(room.id),
    property_id: Number(room.property_id),
    room_number: room.room_number ?? '',
    room_type: room.room_type ?? null,
    floor_number: room.floor_number ?? null,
    description: room.description ?? null,
    price: Number(room.price),
    deposit: Number(room.deposit ?? 0),
    advance_payment:
      room.advance_payment === null || room.advance_payment === undefined
        ? null
        : Number(room.advance_payment),
    status: room.status ?? 'available',
    capacity,
    occupied,
    free_slots: Math.max(capacity - occupied, 0),
    size: room.size === null || room.size === undefined ? null : Number(room.size),
    cover_photo: coverPhoto,
    photos: formattedPhotos,
    tenant: null,
    created_at: room.created_at ?? null,
    updated_at: room.updated_at ?? null,
  };
}

async function handleListLandlordRooms(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const user = await requireLandlord(c);

  if (user instanceof Response) {
    return user;
  }

  const propertyId = parsePositiveInt(c.req.query('propertyId'));

  if (!propertyId) {
    return errorResponse(400, 'propertyId is required');
  }

  const property = await findLandlordRoomProperty(db, propertyId, user.user_id);

  if (!property) {
    return errorResponse(404, 'Property not found or access denied');
  }

  const roomId = parsePositiveInt(c.req.query('id'));

  if (roomId) {
    const room = await getLandlordManagedRoom(db, roomId, propertyId, user.user_id);

    if (!room) {
      return errorResponse(404, 'Room not found');
    }

    const photos = await listLandlordRoomPhotos(db, [roomId]);

    return jsonResponse({
      data: formatLandlordManagedRoom(room, photos.get(roomId) ?? []),
    });
  }

  const rooms = await listLandlordManagedRooms(db, propertyId, user.user_id);
  const roomIds = rooms.map(room => Number(room.id));
  const photos = await listLandlordRoomPhotos(db, roomIds);
  const occupiedRooms = rooms.filter(room => room.status === 'occupied').length;

  return jsonResponse({
    data: {
      property: {
        id: Number(property.id),
        name: property.title,
        status: property.status,
        total_rooms: rooms.length,
        occupied_rooms: occupiedRooms,
      },
      rooms: rooms.map(room => formatLandlordManagedRoom(room, photos.get(Number(room.id)) ?? [])),
    },
  });
}

async function handleCreateLandlordRoom(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const user = await requireLandlord(c);

  if (user instanceof Response) {
    return user;
  }

  const body = await readJsonObject(c.req.raw);
  const propertyId = positiveIntValue(body.property_id);

  if (!propertyId) {
    return errorResponse(400, 'property_id is required');
  }

  const property = await findLandlordRoomProperty(db, propertyId, user.user_id);

  if (!property) {
    return errorResponse(404, 'Property not found or access denied');
  }

  if (isPhpEmpty(body.room_number)) {
    return errorResponse(400, 'room_number is required');
  }

  if (body.price === undefined || body.price === null || body.price === '') {
    return errorResponse(400, 'price is required');
  }

  const roomNumber = String(body.room_number).trim();
  const duplicate = await findDuplicateLandlordRoomNumber(db, propertyId, roomNumber);

  if (duplicate) {
    return errorResponse(409, 'A room with this number already exists in this property');
  }

  const roomType = normalizeRoomType(body.room_type);

  if (!isPhpEmpty(body.room_type) && roomType === null) {
    return errorResponse(400, roomTypeError);
  }

  const capacity = body.capacity === undefined ? 1 : intValue(body.capacity);

  if (capacity < 1 || capacity > maxRoomCapacity) {
    return errorResponse(400, `capacity must be between 1 and ${maxRoomCapacity}`);
  }

  const occupied = body.occupied === undefined ? 0 : intValue(body.occupied);

  if (occupied < 0 || occupied > capacity) {
    return errorResponse(400, 'occupied must be between 0 and capacity');
  }

  const roomId = await createLandlordManagedRoom(db, {
    propertyId,
    landlordId: user.user_id,
    roomNumber,
    roomType: isPhpEmpty(body.room_type) ? null : roomType,
    floorNumber: isPhpEmpty(body.floor_number) ? null : String(body.floor_number).trim(),
    price: floatValue(body.price),
    deposit: isPhpEmpty(body.deposit) ? 0 : floatValue(body.deposit),
    advancePayment: isPhpEmpty(body.advance_payment) ? null : floatValue(body.advance_payment),
    status: normalizeRoomCreateStatus(body.status),
    capacity,
    occupied,
    description: isPhpEmpty(body.description) ? '' : String(body.description),
    size: isPhpEmpty(body.size) ? 0 : floatValue(body.size),
  });
  const room = await getLandlordManagedRoomById(db, roomId);

  if (!room) {
    throw new Error('Created room was not found');
  }

  const photos = await listLandlordRoomPhotos(db, [roomId]);

  return jsonResponse(
    {
      success: true,
      message: 'Room created successfully',
      data: formatLandlordManagedRoom(room, photos.get(roomId) ?? []),
    },
    201
  );
}

async function handleUpdateLandlordRoom(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const user = await requireLandlord(c);

  if (user instanceof Response) {
    return user;
  }

  const body = await readJsonObject(c.req.raw);
  const roomId = parsePositiveInt(c.req.query('id')) ?? positiveIntValue(body.id);

  if (!roomId) {
    return errorResponse(400, 'Room id is required');
  }

  const existing = await findLandlordManagedRoomIdentity(db, roomId, user.user_id);

  if (!existing) {
    return errorResponse(404, 'Room not found or access denied');
  }

  if (
    hasOwnBodyField(body, 'room_number') &&
    String(body.room_number) !== (existing.room_number ?? '')
  ) {
    const duplicate = await findDuplicateLandlordRoomNumber(
      db,
      Number(existing.property_id),
      String(body.room_number),
      roomId
    );

    if (duplicate) {
      return errorResponse(409, 'A room with this number already exists in this property');
    }
  }

  if (hasOwnBodyField(body, 'room_type')) {
    const normalized = normalizeRoomType(body.room_type);

    if (normalized === null) {
      return errorResponse(400, roomTypeError);
    }
  }

  const capacityFromBody = hasOwnBodyField(body, 'capacity') ? intValue(body.capacity) : null;

  if (capacityFromBody !== null && (capacityFromBody < 1 || capacityFromBody > maxRoomCapacity)) {
    return errorResponse(400, `capacity must be between 1 and ${maxRoomCapacity}`);
  }

  // Manual occupancy is the landlord's correction of the booking-driven count
  // (spec D8) — it must stay inside the room's capacity for the tenant-facing
  // "X of Y slots free" to make sense. The current capacity is only read when the
  // payload changes occupancy without capacity.
  if (hasOwnBodyField(body, 'occupied')) {
    const occupied = intValue(body.occupied);
    const capacityForCheck =
      capacityFromBody ?? Number((await getLandlordManagedRoomById(db, roomId))?.capacity ?? 1);

    if (occupied < 0 || occupied > capacityForCheck) {
      return errorResponse(400, 'occupied must be between 0 and capacity');
    }
  }

  await updateLandlordManagedRoom(db, roomId, {
    ...(hasOwnBodyField(body, 'room_number') ? { room_number: String(body.room_number) } : {}),
    ...(hasOwnBodyField(body, 'room_type') ? { room_type: normalizeRoomType(body.room_type) } : {}),
    ...(hasOwnBodyField(body, 'floor_number')
      ? { floor_number: isPhpEmpty(body.floor_number) ? null : String(body.floor_number).trim() }
      : {}),
    ...(hasOwnBodyField(body, 'price') ? { price: floatValue(body.price) } : {}),
    ...(hasOwnBodyField(body, 'deposit')
      ? { deposit: isPhpEmpty(body.deposit) ? 0 : floatValue(body.deposit) }
      : {}),
    ...(hasOwnBodyField(body, 'advance_payment')
      ? {
          advance_payment: isPhpEmpty(body.advance_payment)
            ? null
            : floatValue(body.advance_payment),
        }
      : {}),
    ...(hasOwnBodyField(body, 'status') ? { status: String(body.status) } : {}),
    ...(capacityFromBody !== null ? { capacity: capacityFromBody } : {}),
    ...(hasOwnBodyField(body, 'occupied') ? { occupied: intValue(body.occupied) } : {}),
    ...(hasOwnBodyField(body, 'description') ? { description: String(body.description) } : {}),
    ...(hasOwnBodyField(body, 'size') ? { size: floatValue(body.size) } : {}),
  });

  const room = await getLandlordManagedRoomById(db, roomId);

  if (!room) {
    throw new Error('Updated room was not found');
  }

  const photos = await listLandlordRoomPhotos(db, [roomId]);

  return jsonResponse({
    success: true,
    message: 'Room updated successfully',
    data: formatLandlordManagedRoom(room, photos.get(roomId) ?? []),
  });
}

async function handleDeleteLandlordRoom(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const user = await requireLandlord(c);

  if (user instanceof Response) {
    return user;
  }

  const roomId = parsePositiveInt(c.req.query('id'));

  if (!roomId) {
    return errorResponse(400, 'Room id is required');
  }

  const room = await findLandlordManagedRoomIdentity(db, roomId, user.user_id);

  if (!room) {
    return errorResponse(404, 'Room not found or access denied');
  }

  await softDeleteLandlordManagedRoom(db, roomId);

  return jsonResponse({
    success: true,
    message: 'Room deleted successfully',
  });
}

const roomsRoutes = new Hono<{ Bindings: Env }>();

roomsRoutes.get('/rooms', handleListLandlordRooms);
roomsRoutes.post('/rooms', handleCreateLandlordRoom);
roomsRoutes.put('/rooms', handleUpdateLandlordRoom);
roomsRoutes.delete('/rooms', handleDeleteLandlordRoom);

export default roomsRoutes;
