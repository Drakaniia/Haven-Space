import { afterEach, describe, expect, it } from 'vitest';

import app from '../src/index';
import { signJwt } from '../src/lib/auth';
import {
  createTestDb,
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
  it('redirects a cancelled Google consent back to login with a friendly banner', async () => {
    const { db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      const authorize = await app.request(
        'http://localhost/auth/google/authorize?action=login',
        { headers: { Referer: 'http://localhost:4173/auth/login.html' } },
        env
      );
      const state = stateFromRedirect(authorize);
      const cookie = cookieHeader(authorize);

      const callback = await app.request(
        `http://localhost/auth/google/callback?error=access_denied&state=${encodeURIComponent(
          state
        )}`,
        { headers: { Cookie: cookie } },
        env
      );
      const location = new URL(callback.headers.get('Location') as string);

      expect(callback.status).toBe(302);
      expect(location.origin + location.pathname).toBe('http://localhost:4173/auth/login');
      expect(location.searchParams.get('error')).toBe('Google login was cancelled.');
    } finally {
      await close();
    }
  });

  it('redirects to login with a not-configured banner when OAuth credentials are missing', async () => {
    const { db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      delete env.GOOGLE_CLIENT_ID;
      delete env.GOOGLE_CLIENT_SECRET;

      const authorize = await app.request(
        'http://localhost/auth/google/authorize?action=login',
        { headers: { Referer: 'http://localhost:4173/auth/login.html' } },
        env
      );
      const location = new URL(authorize.headers.get('Location') as string);

      expect(authorize.status).toBe(302);
      expect(location.origin + location.pathname).toBe('http://localhost:4173/auth/login');
      expect(location.searchParams.get('error')).toBe('Google OAuth is not configured');
    } finally {
      await close();
    }
  });

  it('rejects a Google email already linked to a different Google account', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      await pg.exec(`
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
        VALUES ('Other', 'Owner', 'claimed@example.com', '', 'other-google-sub', 'boarder', true, true, 'active', 'new')
      `);

      const authorize = await app.request(
        'http://localhost/auth/google/authorize?action=login',
        { headers: { Referer: 'http://localhost:4173/auth/login.html' } },
        env
      );
      const state = stateFromRedirect(authorize);
      const cookie = cookieHeader(authorize);

      mockGoogleFetch({
        sub: 'different-google-sub',
        email: 'claimed@example.com',
        email_verified: true,
        given_name: 'Different',
        family_name: 'Google',
      });

      const callback = await app.request(
        `http://localhost/auth/google/callback?code=google-code&state=${encodeURIComponent(state)}`,
        { headers: { Cookie: cookie } },
        env
      );
      const location = new URL(callback.headers.get('Location') as string);

      expect(callback.status).toBe(302);
      expect(location.origin + location.pathname).toBe('http://localhost:4173/auth/login');
      expect(location.searchParams.get('error')).toBe(
        'This email is already linked to another Google account'
      );
    } finally {
      await close();
    }
  });

  it('returns 409 on complete when the email is already linked to another Google account', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      await pg.exec(`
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
        VALUES ('Other', 'Owner', 'claimed2@example.com', '', 'other-google-sub', 'boarder', true, true, 'active', 'new')
      `);

      const pendingToken = await signJwt(
        {
          type: 'google_pending',
          googleId: 'different-google-sub',
          email: 'claimed2@example.com',
          link: true,
        },
        'test-secret',
        300
      );
      const complete = await postJson(
        '/auth/google/complete',
        { pendingToken, role: 'boarder' },
        env
      );

      expect(complete.status).toBe(409);
      expect(((await complete.json()) as { error: string }).error).toBe(
        'This email is already linked to another Google account'
      );
    } finally {
      await close();
    }
  });

  it('returns an existing Google user to the redirect path from OAuth state', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      await pg.exec(`
        INSERT INTO users (
          first_name, last_name, email, password_hash, google_id,
          role, is_verified, email_verified, account_status, boarder_status
        )
        VALUES ('Gia', 'Google', 'returning-redirect@example.com', '', 'google-sub-redirect', 'boarder', true, true, 'active', 'new')
      `);

      const authorize = await app.request(
        'http://localhost/auth/google/authorize?action=login&role=boarder&redirect=/haven-ai',
        { headers: { Referer: 'http://localhost:4173/auth/login' } },
        env
      );
      const state = stateFromRedirect(authorize);
      const cookie = cookieHeader(authorize);

      mockGoogleFetch({
        sub: 'google-sub-redirect',
        email: 'returning-redirect@example.com',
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
      expect(location.origin + location.pathname).toBe('http://localhost:4173/haven-ai');
      expect(location.searchParams.get('redirect')).toBe('/haven-ai');
      expect(location.hash?.startsWith('#auth=')).toBe(true);
    } finally {
      await close();
    }
  });

  it('carries the redirect path through a pending Google signup session', async () => {
    const { db, close } = await createTestDb();
    try {
      const env = createEnv(db);

      const authorize = await app.request(
        'http://localhost/auth/google/authorize?action=signup&role=boarder&redirect=/haven-ai',
        { headers: { Referer: 'http://localhost:4173/auth/signup' } },
        env
      );
      const state = stateFromRedirect(authorize);
      const cookie = cookieHeader(authorize);

      mockGoogleFetch({
        sub: 'google-sub-new-redirect',
        email: 'new.redirect@example.com',
        email_verified: true,
        given_name: 'New',
        family_name: 'Redirect',
      });

      const callback = await app.request(
        `http://localhost/auth/google/callback?code=google-code&state=${encodeURIComponent(state)}`,
        { headers: { Cookie: cookie } },
        env
      );
      const token = pendingTokenFromRedirect(callback);

      expect(jwtPayload(token)).toMatchObject({ type: 'google_pending', redirect: '/haven-ai' });
    } finally {
      await close();
    }
  });

  it('rejects open-redirect values in the OAuth redirect claim', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      await pg.exec(`
        INSERT INTO users (
          first_name, last_name, email, password_hash, google_id,
          role, is_verified, email_verified, account_status, boarder_status
        )
        VALUES ('Gia', 'Google', 'open-redirect@example.com', '', 'google-sub-open', 'boarder', true, true, 'active', 'new')
      `);

      const authorize = await app.request(
        'http://localhost/auth/google/authorize?action=login&role=boarder&redirect=//evil.example.com',
        { headers: { Referer: 'http://localhost:4173/auth/login' } },
        env
      );
      const state = stateFromRedirect(authorize);
      const cookie = cookieHeader(authorize);

      mockGoogleFetch({
        sub: 'google-sub-open',
        email: 'open-redirect@example.com',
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

      // The malicious value is dropped — the user lands on the role home instead.
      expect(location.origin + location.pathname).toBe('http://localhost:4173/find-a-room');
      expect(location.searchParams.get('redirect')).toBe('/find-a-room');
    } finally {
      await close();
    }
  });
});
