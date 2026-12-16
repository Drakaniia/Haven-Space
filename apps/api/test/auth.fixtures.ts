import { expect } from 'vitest';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import app from '../src/index';

export { createTestDb } from './pg';

export function createEnv(db: Database): Env {
  return {
    APP_ENV: 'test',
    APP_ORIGIN: 'http://localhost:4173,http://localhost:8788',
    JWT_SECRET: 'test-secret',
    GOOGLE_CLIENT_ID: 'test-google-client',
    GOOGLE_CLIENT_SECRET: 'test-google-secret',
    TEST_DB: db,
  };
}

export async function postCheckEmail(email: unknown, env: Env): Promise<Response> {
  return await app.request(
    'http://localhost/auth/check-email',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    },
    env
  );
}

export function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export function stateFromRedirect(response: Response): string {
  const location = response.headers.get('Location');

  expect(typeof location).toBe('string');

  const state = new URL(location as string).searchParams.get('state');

  expect(typeof state).toBe('string');

  return state as string;
}

export function cookieHeader(response: Response): string {
  const cookie = response.headers.get('Set-Cookie');

  expect(typeof cookie).toBe('string');

  return (cookie as string).split(';')[0];
}

export async function authorizeGoogleSignup(env: Env): Promise<{ cookie: string; state: string }> {
  const authorize = await app.request(
    'http://localhost/auth/google/authorize?action=signup&role=boarder',
    { headers: { Referer: 'http://localhost:4173/auth/signup.html' } },
    env
  );

  expect(authorize.status).toBe(302);
  expect(
    authorize.headers.get('Location')?.startsWith('https://accounts.google.com/o/oauth2/v2/auth?')
  ).toBe(true);

  return {
    cookie: cookieHeader(authorize),
    state: stateFromRedirect(authorize),
  };
}

export function pendingTokenFromRedirect(response: Response): string {
  const location = response.headers.get('Location');

  expect(typeof location).toBe('string');

  const url = new URL(location as string);
  expect(url.hash?.startsWith('#google-pending=')).toBe(true);

  return decodeURIComponent(url.hash.slice('#google-pending='.length));
}

export function jwtPayload(token: string): Record<string, unknown> {
  const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');

  return JSON.parse(atob(padded)) as Record<string, unknown>;
}

export function postJson(path: string, body: unknown, env: Env): Promise<Response> {
  return app.request(
    `http://localhost${path}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    env
  );
}

export const originalFetch = globalThis.fetch;

export function mockGoogleFetch(profile: Record<string, unknown>): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (url === 'https://oauth2.googleapis.com/token') {
      const body = init?.body?.toString() || '';

      expect(body).toContain('grant_type=authorization_code');
      expect(body).toContain('client_id=test-google-client');
      expect(body).toContain('client_secret=test-google-secret');

      return new Response(
        JSON.stringify({
          access_token: 'google-access-token',
          expires_in: 3600,
          scope: 'openid profile email',
          token_type: 'Bearer',
        }),
        { headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://openidconnect.googleapis.com/v1/userinfo') {
      expect(init?.headers).toEqual({
        Authorization: 'Bearer google-access-token',
      });

      return new Response(JSON.stringify(profile), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return originalFetch(input, init);
  }) as typeof fetch;
}
