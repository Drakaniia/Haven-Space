import type { Env } from '../env';
import { HttpError } from './http';

export type FileVisibility = 'public' | 'private';

export interface StoredFile {
  key: string;
  url: string;
  name: string;
  size: number;
  type: string;
}

const FILE_PATH = /^\/files\/(public|private)\/(.+)$/;

function bucketFor(env: Env, visibility: FileVisibility): R2Bucket {
  const bucket = visibility === 'public' ? env.PUBLIC_FILES : env.PRIVATE_FILES;

  if (!bucket) {
    throw new HttpError(500, 'File storage is not configured', { code: 'storage_missing' });
  }

  return bucket;
}

export function bucketForVisibility(env: Env, visibility: FileVisibility): R2Bucket {
  return bucketFor(env, visibility);
}

function extensionOf(name: string): string {
  const match = /\.([a-z0-9]{1,8})$/i.exec(name);

  return match ? match[1].toLowerCase() : 'bin';
}

/** Key layout `<purpose>/<ownerId>/<uuid>.<ext>`; access checks read purpose and owner from it. */
export function parseFileKey(key: string): { purpose: string; ownerId: number } | null {
  const [purpose, owner] = key.split('/');
  const ownerId = Number.parseInt(owner ?? '', 10);

  return purpose && Number.isFinite(ownerId) ? { purpose, ownerId } : null;
}

export function fileUrl(origin: string, visibility: FileVisibility, key: string): string {
  return `${origin}/files/${visibility}/${key}`;
}

/** Parses a URL minted by `storeFiles`; null for legacy or foreign URLs. */
export function parseFileUrl(url: string): { visibility: FileVisibility; key: string } | null {
  try {
    const match = FILE_PATH.exec(new URL(url).pathname);

    return match
      ? { visibility: match[1] as FileVisibility, key: decodeURIComponent(match[2]) }
      : null;
  } catch {
    return null;
  }
}

export async function storeFiles(
  env: Env,
  requestUrl: string,
  files: File[],
  options: { visibility: FileVisibility; purpose: string; ownerId: number }
): Promise<StoredFile[]> {
  const bucket = bucketFor(env, options.visibility);
  const origin = new URL(requestUrl).origin;

  return await Promise.all(
    files.map(async file => {
      const key = `${options.purpose}/${options.ownerId}/${crypto.randomUUID()}.${extensionOf(
        file.name
      )}`;

      await bucket.put(key, await file.arrayBuffer(), {
        httpMetadata: { contentType: file.type || 'application/octet-stream' },
      });

      return {
        key,
        url: fileUrl(origin, options.visibility, key),
        name: file.name,
        size: file.size,
        type: file.type,
      };
    })
  );
}

export async function deleteStoredFileByUrl(env: Env, url: string): Promise<void> {
  const parsed = parseFileUrl(url);

  if (parsed) {
    await bucketFor(env, parsed.visibility).delete(parsed.key);
  }
}
