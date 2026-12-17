import { describe, expect, it } from 'vitest';

import type { Env } from '../src/env';
import app from '../src/index';
import { createMemoryR2 } from './memory-r2';
import { createTestDb } from './pg';

async function setup() {
  const ctx = await createTestDb();
  await ctx.pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, role, is_verified, email_verified, account_status)
    VALUES
      (1, 'Ada', 'Admin', 'admin@example.com', 'admin', true, true, 'active'),
      (2, 'Benny', 'Boarder', 'boarder@example.com', 'boarder', true, true, 'active'),
      (4, 'Cora', 'Boarder', 'cora@example.com', 'boarder', true, true, 'active');
  `);
  const publicR2 = createMemoryR2();
  const privateR2 = createMemoryR2();
  await publicR2.bucket.put('avatar/2/a.png', new TextEncoder().encode('pub').buffer as ArrayBuffer, {
    httpMetadata: { contentType: 'image/png' },
  });
  await privateR2.bucket.put('verification/2/doc.jpg', new TextEncoder().encode('priv').buffer as ArrayBuffer, {
    httpMetadata: { contentType: 'image/jpeg' },
  });
  const env: Env = {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost',
    JWT_SECRET: 'test-secret',
    TEST_DB: ctx.db,
    PUBLIC_FILES: publicR2.bucket,
    PRIVATE_FILES: privateR2.bucket,
  };

  return { ...ctx, env };
}

const get = (env: Env, path: string, userId?: string) =>
  app.request(
    `http://localhost${path}`,
    { headers: userId ? { 'X-User-ID': userId } : {} },
    env
  );

describe('file serving routes', () => {
  it('serves public files without auth and 404s missing ones', async () => {
    const { env, close } = await setup();

    try {
      const ok = await get(env, '/files/public/avatar/2/a.png');

      expect(ok.status).toBe(200);
      expect(ok.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(ok.headers.get('Content-Type')).toBe('image/png');
      expect(await ok.text()).toBe('pub');
      expect((await get(env, '/files/public/avatar/2/missing.png')).status).toBe(404);
    } finally {
      await close();
    }
  });

  it('guards private files by owner and admin', async () => {
    const { env, close } = await setup();
    const path = '/files/private/verification/2/doc.jpg';

    try {
      expect((await get(env, path)).status).toBe(401);

      const owner = await get(env, path, '2');
      expect(owner.status).toBe(200);
      expect(owner.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(await owner.text()).toBe('priv');

      expect((await get(env, path, '4')).status).toBe(404);
      expect((await get(env, path, '1')).status).toBe(200);
      expect((await get(env, '/files/private/verification/2/none.jpg', '1')).status).toBe(404);
    } finally {
      await close();
    }
  });
});
