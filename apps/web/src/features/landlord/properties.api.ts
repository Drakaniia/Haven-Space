import { getApiBaseUrl } from '../../shared/api/config';
import type {
  LandlordPropertiesResponse,
  LandlordPropertyDetailResponse,
  LandlordRoomListResponse,
  RoomMutationResponse,
  UploadPhotosResponse,
} from '@haven-space/contracts/landlord';
import { ApiRequestError, apiFetch, jsonOptions } from '../../shared/api/http';

const base = () => getApiBaseUrl();

export function getProperties(token: string): Promise<LandlordPropertiesResponse> {
  return apiFetch<LandlordPropertiesResponse>(base(), '/api/landlord/properties', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function getProperty(token: string, id: number): Promise<LandlordPropertyDetailResponse> {
  return apiFetch<LandlordPropertyDetailResponse>(
    base(),
    `/api/landlord/properties?id=${encodeURIComponent(id)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
}

export function createListing(
  token: string,
  input: Record<string, unknown>
): Promise<{
  message: string;
  data: { id: number; title: string; status: string; room_ids: number[] };
}> {
  return apiFetch(
    base(),
    '/api/landlord/listings',
    jsonOptions(token, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  );
}

export function updateListing(
  token: string,
  id: number,
  input: Record<string, unknown>
): Promise<{ message: string; data: { id: number } }> {
  return apiFetch(
    base(),
    `/api/landlord/listings/${id}`,
    jsonOptions(token, {
      method: 'PUT',
      body: JSON.stringify(input),
    })
  );
}

/** Publish (`available`) or unpublish (`hidden`) a listing (issue #99). */
export function setListingPublication(
  token: string,
  id: number,
  status: 'available' | 'hidden'
): Promise<{ message: string; data: { id: number; status: 'available' | 'hidden' } }> {
  return apiFetch(
    base(),
    `/api/landlord/listings/${id}/publication`,
    jsonOptions(token, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    })
  );
}

export function deleteProperty(
  token: string,
  id: number
): Promise<{ success: boolean; message: string; data?: Record<string, unknown> }> {
  return apiFetch(
    base(),
    `/api/landlord/properties?id=${encodeURIComponent(id)}`,
    jsonOptions(token, {
      method: 'DELETE',
    })
  );
}

export function removePropertyAccess(
  token: string,
  propertyId: number,
  landlordId: number,
  body: { reason?: string } = {}
): Promise<{ message: string }> {
  return apiFetch(
    base(),
    `/api/landlord/properties/${propertyId}/access/${landlordId}/remove`,
    jsonOptions(token, {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );
}

export function getRooms(token: string, propertyId: number): Promise<LandlordRoomListResponse> {
  return apiFetch<LandlordRoomListResponse>(
    base(),
    `/api/landlord/rooms?propertyId=${encodeURIComponent(propertyId)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
}

export function createRoom(
  token: string,
  input: Record<string, unknown>
): Promise<RoomMutationResponse> {
  return apiFetch<RoomMutationResponse>(
    base(),
    '/api/landlord/rooms',
    jsonOptions(token, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  );
}

export function updateRoom(
  token: string,
  id: number,
  input: Record<string, unknown>
): Promise<RoomMutationResponse> {
  return apiFetch<RoomMutationResponse>(
    base(),
    `/api/landlord/rooms?id=${encodeURIComponent(id)}`,
    jsonOptions(token, {
      method: 'PUT',
      body: JSON.stringify(input),
    })
  );
}

export function deleteRoom(
  token: string,
  id: number
): Promise<{ success: boolean; message: string }> {
  return apiFetch(
    base(),
    `/api/landlord/rooms?id=${encodeURIComponent(id)}`,
    jsonOptions(token, {
      method: 'DELETE',
    })
  );
}
/**
 * Photo uploads must reject on a non-2xx response — the create-listing flow
 * depends on knowing which room's upload failed so it can name it in a toast
 * instead of reporting a false success (spec `create-listing-room-details` R8).
 */
async function parsePhotoUpload(
  response: Response,
  fallback: string
): Promise<UploadPhotosResponse> {
  const body = (await response.json().catch(() => ({}))) as UploadPhotosResponse &
    Record<string, unknown>;

  if (!response.ok) {
    throw new ApiRequestError(
      response.status,
      String(body.error ?? body.message ?? `${fallback} (${response.status})`),
      body
    );
  }

  return body;
}

export async function uploadPropertyPhotos(
  token: string,
  propertyId: number,
  files: File[]
): Promise<UploadPhotosResponse> {
  const form = new FormData();
  files.forEach(file => form.append('propertyPhotos[]', file));
  const response = await fetch(`${base()}/api/landlord/listings/${propertyId}/photos`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  return parsePhotoUpload(response, 'Failed to upload photos');
}

export async function uploadRoomPhotos(
  token: string,
  roomId: number,
  files: File[]
): Promise<UploadPhotosResponse> {
  const form = new FormData();
  files.forEach(file => form.append('roomPhotos[]', file));
  const response = await fetch(`${base()}/api/landlord/rooms/${roomId}/photos`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  return parsePhotoUpload(response, 'Failed to upload photos');
}

export async function uploadTemporaryPhotos(
  token: string,
  files: File[]
): Promise<UploadPhotosResponse> {
  const form = new FormData();
  files.forEach(file => form.append('photos[]', file));
  const response = await fetch(`${base()}/api/landlord/upload-photos`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  return (await response.json()) as UploadPhotosResponse;
}

export function setRoomPhotoCover(
  token: string,
  roomId: number,
  photoId: number
): Promise<{ success: boolean; message: string }> {
  return apiFetch(
    base(),
    `/api/landlord/rooms/${roomId}/photos`,
    jsonOptions(token, {
      method: 'PATCH',
      body: JSON.stringify({ photo_id: photoId }),
    })
  );
}

export function deleteRoomPhoto(
  token: string,
  roomId: number,
  photoId: number
): Promise<{ success: boolean; message: string }> {
  return apiFetch(
    base(),
    `/api/landlord/rooms/${roomId}/photos`,
    jsonOptions(token, {
      method: 'DELETE',
      body: JSON.stringify({ photo_id: photoId }),
    })
  );
}
