import { Hono, type Context } from 'hono';

import type { Env } from '../../../env';
import { requireD1 } from '../../../lib/d1';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { deleteUploadThingFileByUrl, uploadFilesToUploadThing } from '../../../lib/uploadthing';
import { readJsonObject } from '../../../lib/validation';
import {
  clearLandlordRoomCover,
  createLandlordRoomPhoto,
  deleteLandlordRoomPhoto,
  findLandlordManagedRoomIdentity,
  findLandlordRoomPhoto,
  findNextLandlordRoomPhoto,
  getLandlordRoomPhotoStats,
  setLandlordRoomPhotoCover,
} from '../repositories/landlord-rooms';
import {
  fileExtension,
  maxPhotoSizeBytes,
  parsePositiveInt,
  positiveIntValue,
  requireLandlord,
  roomPhotoFiles,
} from './shared';

const allowedRoomPhotoExtensions = new Set(['jpg', 'jpeg', 'png', 'webp']);

async function handleUploadRoomPhotos(c: Context<{ Bindings: Env }>) {
  const db = requireD1(c.env);
  const user = await requireLandlord(c);

  if (user instanceof Response) {
    return user;
  }

  const roomId = parsePositiveInt(c.req.param('id'));

  if (!roomId) {
    return errorResponse(400, 'Invalid room ID in URL');
  }

  const room = await findLandlordManagedRoomIdentity(db, roomId, user.user_id);

  if (!room) {
    return errorResponse(404, 'Room not found or access denied');
  }

  let formData: FormData;

  try {
    formData = await c.req.raw.formData();
  } catch {
    return errorResponse(400, 'No photos provided (field name: roomPhotos[])');
  }

  const files = roomPhotoFiles(formData);

  if (files.length === 0) {
    return errorResponse(400, 'No photos provided (field name: roomPhotos[])');
  }

  const errors: string[] = [];
  const validFiles = files.filter(file => {
    const extension = fileExtension(file.name);

    if (!allowedRoomPhotoExtensions.has(extension)) {
      errors.push(`File ${file.name}: unsupported type (allowed: jpg, png, webp)`);
      return false;
    }

    if (file.size > maxPhotoSizeBytes) {
      errors.push(`File ${file.name}: exceeds 5 MB limit`);
      return false;
    }

    return true;
  });

  if (validFiles.length === 0) {
    return jsonResponse(
      {
        error: 'No photos were saved. Check file types (jpg/png/webp) and sizes (max 5 MB).',
        errors,
      },
      400
    );
  }

  const stats = await getLandlordRoomPhotoStats(db, roomId);
  const uploadResults = await uploadFilesToUploadThing(c.env, validFiles, {
    landlordId: user.user_id,
    propertyId: Number(room.property_id),
    roomId,
    route: 'landlord-room-photos',
  });
  const uploaded: Array<{
    id: number;
    photo_url: string;
    is_cover: boolean;
    display_order: number;
  }> = [];

  for (const [index, result] of uploadResults.entries()) {
    const photoUrl = result.data?.ufsUrl ?? result.data?.url ?? result.data?.appUrl ?? null;

    if (!photoUrl) {
      errors.push(
        `File ${validFiles[index]?.name ?? 'photo'}: ${result.error?.message ?? 'failed to upload'}`
      );
      continue;
    }

    const displayOrder = stats.maxOrder + 1 + uploaded.length;
    const isCover = stats.photoCount === 0 && uploaded.length === 0 ? 1 : 0;
    const photoId = await createLandlordRoomPhoto(db, roomId, photoUrl, isCover, displayOrder);
    uploaded.push({
      id: photoId,
      photo_url: photoUrl,
      is_cover: Boolean(isCover),
      display_order: displayOrder,
    });
  }

  if (uploaded.length === 0) {
    return jsonResponse(
      {
        error: 'No photos were saved. Check file types (jpg/png/webp) and sizes (max 5 MB).',
        errors,
      },
      400
    );
  }

  return jsonResponse(
    {
      success: true,
      message: `${uploaded.length} photo(s) uploaded successfully`,
      data: {
        photos: uploaded,
        errors,
      },
    },
    201
  );
}

async function handleSetRoomPhotoCover(c: Context<{ Bindings: Env }>) {
  const db = requireD1(c.env);
  const user = await requireLandlord(c);

  if (user instanceof Response) {
    return user;
  }

  const roomId = parsePositiveInt(c.req.param('id'));

  if (!roomId) {
    return errorResponse(400, 'Invalid room ID in URL');
  }

  const room = await findLandlordManagedRoomIdentity(db, roomId, user.user_id);

  if (!room) {
    return errorResponse(404, 'Room not found or access denied');
  }

  const body = await readJsonObject(c.req.raw);
  const photoId = positiveIntValue(body.photo_id);

  if (!photoId) {
    return errorResponse(400, 'photo_id is required');
  }

  const photo = await findLandlordRoomPhoto(db, roomId, photoId);

  if (!photo) {
    return errorResponse(404, 'Photo not found');
  }

  await clearLandlordRoomCover(db, roomId);
  await setLandlordRoomPhotoCover(db, photoId);

  return jsonResponse({
    success: true,
    message: 'Cover photo updated',
  });
}

async function handleDeleteRoomPhoto(c: Context<{ Bindings: Env }>) {
  const db = requireD1(c.env);
  const user = await requireLandlord(c);

  if (user instanceof Response) {
    return user;
  }

  const roomId = parsePositiveInt(c.req.param('id'));

  if (!roomId) {
    return errorResponse(400, 'Invalid room ID in URL');
  }

  const room = await findLandlordManagedRoomIdentity(db, roomId, user.user_id);

  if (!room) {
    return errorResponse(404, 'Room not found or access denied');
  }

  const body = await readJsonObject(c.req.raw);
  const photoId = positiveIntValue(body.photo_id);

  if (!photoId) {
    return errorResponse(400, 'photo_id is required');
  }

  const photo = await findLandlordRoomPhoto(db, roomId, photoId);

  if (!photo) {
    return errorResponse(404, 'Photo not found');
  }

  await deleteLandlordRoomPhoto(db, photoId);

  if (photo.is_cover) {
    const nextPhoto = await findNextLandlordRoomPhoto(db, roomId);

    if (nextPhoto) {
      await setLandlordRoomPhotoCover(db, nextPhoto.id);
    }
  }

  try {
    await deleteUploadThingFileByUrl(c.env, photo.photo_url);
  } catch (error) {
    console.warn('Failed to delete UploadThing room photo', error);
  }

  return jsonResponse({
    success: true,
    message: 'Photo deleted',
  });
}

const roomPhotosRoutes = new Hono<{ Bindings: Env }>();

roomPhotosRoutes.post('/rooms/:id/photos', handleUploadRoomPhotos);
roomPhotosRoutes.patch('/rooms/:id/photos', handleSetRoomPhotoCover);
roomPhotosRoutes.delete('/rooms/:id/photos', handleDeleteRoomPhoto);

export default roomPhotosRoutes;
