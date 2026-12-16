import { afterEach, describe, expect, it } from 'vitest';
import { Database } from './sqlite';
import { hash } from 'bcryptjs';

import app from '../src/index';
import { signJwt } from '../src/lib/auth';
import {
  runMigrations,
  createEnv,
  stateFromRedirect,
  cookieHeader,
  pendingTokenFromRedirect,
  jwtPayload,
  postJson,
  originalFetch,
  mockGoogleFetch,
} from './auth.fixtures';

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('auth routes', () => {
  it('routes an existing unlinked email to the chooser in link-confirm mode without linking', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    const env = createEnv(sqlite);
    sqlite
      .prepare(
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
          VALUES ('Paula', 'Password', 'paula@example.com', '$2y$10$hash', 'boarder', 1, 1, 'active', 'new')
        `
      )
      .run();

    const authorize = await app.request(
      'http://localhost/auth/google/authorize?action=login',
      { headers: { Referer: 'http://localhost:4173/auth/login.html' } },
      env
    );
    const state = stateFromRedirect(authorize);
    const cookie = cookieHeader(authorize);

    mockGoogleFetch({
      sub: 'google-sub-linked',
      email: 'paula@example.com',
      email_verified: true,
      given_name: 'Paula',
      family_name: 'Password',
      picture: 'https://example.com/paula.jpg',
    });

    const callback = await app.request(
      `http://localhost/api/auth/google/callback?code=google-code&state=${encodeURIComponent(
        state
      )}`,
      { headers: { Cookie: cookie } },
      env
    );
    const location = new URL(callback.headers.get('Location') as string);
    const token = pendingTokenFromRedirect(callback);
    const payload = jwtPayload(token);

    expect(callback.status).toBe(302);
    expect(location.origin + location.pathname).toBe('http://localhost:4173/auth/choose-role');
    expect(payload.link).toBe(true);

    // Nothing is linked until the user confirms on the chooser.
    expect(
      sqlite.prepare('SELECT google_id FROM users WHERE email = ?').get('paula@example.com')
    ).toEqual({ google_id: null });
  });

  it('links the Google identity to an existing password account on complete', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    const env = createEnv(sqlite);
    const passwordHash = await hash('correct-horse-battery', 4);

    sqlite
      .prepare(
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
          VALUES ('Paula', 'Password', 'paula2@example.com', ?, 'boarder', 1, 1, 'active', 'new')
        `
      )
      .run(passwordHash);

    const authorize = await app.request(
      'http://localhost/auth/google/authorize?action=login',
      { headers: { Referer: 'http://localhost:4173/auth/login.html' } },
      env
    );
    const state = stateFromRedirect(authorize);
    const cookie = cookieHeader(authorize);

    mockGoogleFetch({
      sub: 'google-sub-linked2',
      email: 'paula2@example.com',
      email_verified: true,
      given_name: 'Paula',
      family_name: 'Password',
    });

    const callback = await app.request(
      `http://localhost/api/auth/google/callback?code=google-code&state=${encodeURIComponent(
        state
      )}`,
      { headers: { Cookie: cookie } },
      env
    );
    const token = pendingTokenFromRedirect(callback);

    const complete = await postJson('/auth/google/complete', { pendingToken: token }, env);

    expect(complete.status).toBe(200);
    expect(
      sqlite.prepare('SELECT google_id FROM users WHERE email = ?').get('paula2@example.com')
    ).toEqual({ google_id: 'google-sub-linked2' });

    // Password login still works after the identity is linked.
    const login = await postJson(
      '/auth/login',
      { email: 'paula2@example.com', password: 'correct-horse-battery' },
      env
    );

    expect(login.status).toBe(200);
  });

  it('rejects missing, invalid, and expired pending tokens on complete', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    const env = createEnv(sqlite);

    const missing = await postJson('/auth/google/complete', { role: 'boarder' }, env);
    expect(missing.status).toBe(401);

    const invalid = await postJson(
      '/auth/google/complete',
      { pendingToken: 'not-a-jwt', role: 'boarder' },
      env
    );
    expect(invalid.status).toBe(401);

    const malformedSignature = await postJson(
      '/auth/google/complete',
      {
        pendingToken: 'header.' + btoa(JSON.stringify({ type: 'google_pending' })) + '.s',
        role: 'boarder',
      },
      env
    );
    expect(malformedSignature.status).toBe(401);

    const expiredToken = await signJwt(
      { type: 'google_pending', googleId: 'google-sub-expired', email: 'expired@example.com' },
      'test-secret',
      -60
    );
    const expired = await postJson(
      '/auth/google/complete',
      { pendingToken: expiredToken, role: 'boarder' },
      env
    );
    expect(expired.status).toBe(401);
  });

  it('skips the chooser and issues tokens for an already-linked Google user', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    const env = createEnv(sqlite);
    sqlite
      .prepare(
        `
          INSERT INTO users (
            first_name,
            last_name,
            email,
            password_hash,
            google_id,
            role,
            is_verified,
            email_verified,
            account_status,
            boarder_status
          )
          VALUES ('Gia', 'Google', 'returning@example.com', '', 'google-sub-return', 'boarder', 1, 1, 'active', 'new')
        `
      )
      .run();

    const authorize = await app.request(
      'http://localhost/auth/google/authorize?action=login',
      { headers: { Referer: 'http://localhost:4173/auth/login.html' } },
      env
    );
    const state = stateFromRedirect(authorize);
    const cookie = cookieHeader(authorize);

    mockGoogleFetch({
      sub: 'google-sub-return',
      email: 'returning@example.com',
      email_verified: true,
      given_name: 'Gia',
      family_name: 'Google',
    });

    const callback = await app.request(
      `http://localhost/auth/google/callback?code=google-code&state=${encodeURIComponent(state)}`,
      { headers: { Cookie: cookie } },
      env
    );
    const location = new URL(callback.headers.get('Location') as string);

    expect(callback.status).toBe(302);
    expect(location.hash?.startsWith('#auth=')).toBe(true);
    expect(location.origin + location.pathname).toBe('http://localhost:4173/find-a-room');
  });
});
