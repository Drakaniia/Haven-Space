import type { Context } from 'hono';

import type { Env } from '../../../env';
import { HttpError } from '../../../lib/http';
import { storeFiles } from '../../../lib/storage';
import { sniffImageType } from '../../payments/routes/shared';
import type { StoredPhoto } from '../repositories';

export const MAX_PHOTOS = 5;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export const text = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() && value.trim().length <= max ? value.trim() : null;

export function badRequest(message: string, code = 'maintenance_invalid'): never {
  throw new HttpError(400, message, { code });
}

export async function readForm(c: Context<{ Bindings: Env }>): Promise<FormData> {
  try {
    return await c.req.formData();
  } catch {
    return badRequest('Expected multipart/form-data');
  }
}

/** Validates `photos` files (count, size, type AND magic bytes) and stores them privately. */
export async function storePhotos(
  c: Context<{ Bindings: Env }>,
  form: FormData,
  ownerId: number
): Promise<StoredPhoto[]> {
  const files = form
    .getAll('photos')
    .filter((entry): entry is File => typeof entry !== 'string' && entry.size >= 0);

  if (files.length > MAX_PHOTOS) badRequest(`At most ${MAX_PHOTOS} photos are allowed`);

  const checked: File[] = [];

  for (const file of files) {
    if (file.size === 0) badRequest('A photo is empty');
    if (file.size > MAX_PHOTO_BYTES) badRequest('Each photo must be less than 5MB');

    const type = await sniffImageType(file);

    if (!type || !PHOTO_TYPES.has(type)) {
      badRequest('Invalid file type. Only JPEG, PNG, and WebP are allowed');
    }

    const base = (file.name || 'photo').replace(/\.[^.]*$/, '') || 'photo';
    checked.push(
      file.type === type ? file : new File([file], `${base}.${type.split('/')[1]}`, { type })
    );
  }

  if (checked.length === 0) return [];

  const stored = await storeFiles(c.env, c.req.url, checked, {
    visibility: 'private',
    purpose: 'maintenance',
    ownerId,
  });

  return stored.map(s => ({ url: s.url, key: s.key, name: s.name }));
}
