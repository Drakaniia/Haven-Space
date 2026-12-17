export interface MemoryR2 {
  bucket: R2Bucket;
  /** Keys currently stored. */
  keys(): string[];
  /** Content type stored for a key. */
  contentType(key: string): string | undefined;
  /** Keys passed to delete(), in call order. */
  deleted: string[];
}

/** Minimal in-memory R2Bucket: only the put/get/delete surface the API uses. */
export function createMemoryR2(): MemoryR2 {
  const objects = new Map<string, { data: ArrayBuffer; contentType?: string }>();
  const deleted: string[] = [];

  const bucket = {
    async put(key: string, value: ArrayBuffer, options?: R2PutOptions) {
      const httpMetadata = options?.httpMetadata as R2HTTPMetadata | undefined;
      objects.set(key, { data: value, contentType: httpMetadata?.contentType });
    },
    async get(key: string) {
      const object = objects.get(key);

      if (!object) {
        return null;
      }

      return {
        body: new Response(object.data).body,
        httpEtag: `"${key}"`,
        writeHttpMetadata(headers: Headers) {
          if (object.contentType) {
            headers.set('Content-Type', object.contentType);
          }
        },
      };
    },
    async delete(key: string) {
      deleted.push(key);
      objects.delete(key);
    },
  } as unknown as R2Bucket;

  return {
    bucket,
    keys: () => [...objects.keys()],
    contentType: key => objects.get(key)?.contentType,
    deleted,
  };
}
