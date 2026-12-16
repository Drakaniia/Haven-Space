import { afterEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';

import { signJwt } from '../src/lib/auth';
import { createEnv, createTestDb, postChat } from './ai.fixtures';

const originalFetch = globalThis.fetch;
let geminiCalls = 0;
let geminiFails = false;

/** Mock the Gemini generateContent API used by the AI route. */
function mockGemini(): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/')) {
      geminiCalls += 1;

      if (geminiFails) {
        return new Response('provider exploded', { status: 500 });
      }

      const isStream = url.includes(':streamGenerateContent');

      if (isStream) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode(
                'data: {"candidates":[{"content":{"parts":[{"text":"Mock stream"}]}}]}\n\n'
              )
            );
            controller.close();
          },
        });

        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }

      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Mock answer' }] } }] }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    return originalFetch(input, init);
  }) as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  geminiCalls = 0;
  geminiFails = false;
});

function usageCookieValue(response: Response): string | null {
  const cookie = response.headers.get('Set-Cookie');

  if (!cookie) return null;

  return cookie.split(';')[0].split('=')[1] ?? null;
}

function jwtPayload(token: string): Record<string, unknown> {
  const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');

  return JSON.parse(atob(padded)) as Record<string, unknown>;
}

async function insertUser(
  pg: PGlite,
  user: { role: string; email: string; firstName?: string }
): Promise<void> {
  await pg.query(
    `
      INSERT INTO users (
        first_name,
        last_name,
        email,
        password_hash,
        role,
        is_verified,
        email_verified,
        account_status,
        boarder_status
      )
      VALUES ($1, 'User', $2, '$2y$10$hash', $3, true, true, 'active', $4)
    `,
    [user.firstName ?? 'Test', user.email, user.role, user.role === 'boarder' ? 'new' : null]
  );
}

function phDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
}

describe('ai chat response limits', () => {
  it('allows a guest one response and blocks the second with 429', async () => {
    const { db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      mockGemini();

      const first = await postChat(env, { message: 'Find a room' });

      expect(first.status).toBe(200);
      // Room searches also carry property_count (0 here — no published listings).
      expect(await first.json()).toMatchObject({ success: true, response: 'Mock answer' });

      const cookie = usageCookieValue(first);
      expect(typeof cookie).toBe('string');
      expect(jwtPayload(cookie as string)).toMatchObject({ kind: 'guest', count: 1 });

      const second = await postChat(env, { message: 'Another question', cookie: cookie as string });

      expect(second.status).toBe(429);
      expect(await second.json()).toEqual({
        success: false,
        error: "You've used your one free Haven AI question. Log in or sign up for unlimited chat.",
        code: 'AI_LIMIT_REACHED',
        limit: { scope: 'guest', max: 1 },
      });
      // The blocked request never reached the AI provider.
      expect(geminiCalls).toBe(1);
    } finally {
      await close();
    }
  });

  it('refunds the guest freebie when the provider fails', async () => {
    const { db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      mockGemini();

      geminiFails = true;
      const failed = await postChat(env, { message: 'Hi' });

      expect(failed.status).toBe(502);
      expect(failed.headers.get('Set-Cookie')).toBeNull();
      expect(((await failed.json()) as { code: string }).code).toBe('AI_PROVIDER_ERROR');

      // The freebie is preserved, so a retry succeeds and then writes the cookie.
      geminiFails = false;
      const retry = await postChat(env, { message: 'Hi' });

      expect(retry.status).toBe(200);
      expect(await retry.json()).toEqual({
        success: true,
        response: 'Mock answer',
        property_count: 0,
      });
      expect(usageCookieValue(retry)).toContain('.');
    } finally {
      await close();
    }
  });

  it('enforces the daily cap of 10 for authenticated users', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      mockGemini();
      await insertUser(pg, { role: 'boarder', email: 'boarder@example.com' });

      let cookie: string | null = null;

      for (let index = 0; index < 10; index += 1) {
        const response = await postChat(env, {
          message: `Question ${index + 1}`,
          cookie: cookie ?? undefined,
          userId: 1,
        });

        expect(response.status).toBe(200);
        cookie = usageCookieValue(response);
        expect(typeof cookie).toBe('string');
      }

      const payload = jwtPayload(cookie as string);
      expect(payload).toMatchObject({
        kind: 'user',
        user_id: 1,
        date: phDate(),
        count: 10,
      });

      const eleventh = await postChat(env, {
        message: 'Question 11',
        cookie: cookie as string,
        userId: 1,
      });

      expect(eleventh.status).toBe(429);
      expect(await eleventh.json()).toEqual({
        success: false,
        error: "You've reached today's limit of 10 Haven AI questions. Come back tomorrow.",
        code: 'AI_LIMIT_REACHED',
        limit: { scope: 'user', max: 10 },
      });
      expect(geminiCalls).toBe(10);
    } finally {
      await close();
    }
  });

  it('resets the daily cap when the cookie date is stale', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      mockGemini();
      await insertUser(pg, { role: 'boarder', email: 'boarder@example.com' });

      const staleCookie = await signJwt(
        { kind: 'user', user_id: 1, date: '2000-01-01', count: 10 },
        'test-secret',
        3600
      );

      const response = await postChat(env, { cookie: staleCookie, userId: 1 });

      expect(response.status).toBe(200);
      expect(jwtPayload(usageCookieValue(response) as string)).toMatchObject({
        kind: 'user',
        user_id: 1,
        date: phDate(),
        count: 1,
      });
    } finally {
      await close();
    }
  });

  it('exempts admins from response limits', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      mockGemini();
      await insertUser(pg, { role: 'admin', email: 'admin@example.com' });

      for (let index = 0; index < 12; index += 1) {
        const response = await postChat(env, { message: `Admin q${index}`, userId: 1 });

        expect(response.status).toBe(200);
        // No usage cookie is written for admins.
        expect(response.headers.get('Set-Cookie')).toBeNull();
      }

      expect(geminiCalls).toBe(12);
    } finally {
      await close();
    }
  });

  it('treats a tampered or malformed cookie as absent', async () => {
    const { db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      mockGemini();

      const tampered = await postChat(env, { cookie: 'not-a-real-jwt' });

      expect(tampered.status).toBe(200);
      expect(await tampered.json()).toEqual({
        success: true,
        response: 'Mock answer',
        property_count: 0,
      });
      // A fresh guest cookie is issued.
      expect(jwtPayload(usageCookieValue(tampered) as string)).toMatchObject({ kind: 'guest' });
    } finally {
      await close();
    }
  });

  it('blocks a blocked guest streaming request with a JSON 429', async () => {
    const { db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      mockGemini();

      const first = await postChat(env, { message: 'Stream me', stream: true });

      expect(first.status).toBe(200);
      expect(first.headers.get('content-type')).toContain('text/event-stream');
      const cookie = usageCookieValue(first);
      expect(typeof cookie).toBe('string');

      const second = await postChat(env, {
        message: 'Again',
        cookie: cookie as string,
        stream: true,
      });

      expect(second.status).toBe(429);
      expect(second.headers.get('content-type')).toContain('application/json');
      expect(((await second.json()) as { code: string }).code).toBe('AI_LIMIT_REACHED');
      expect(geminiCalls).toBe(1);
    } finally {
      await close();
    }
  });
});
