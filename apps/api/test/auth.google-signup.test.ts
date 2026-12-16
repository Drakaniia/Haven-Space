import { afterEach, describe, expect, it } from 'vitest';

import app from '../src/index';
import {
  createTestDb,
  createEnv,
  authHeaders,
  authorizeGoogleSignup,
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
  it('starts Google OAuth with a signed state cookie', async () => {
    const { db, close } = await createTestDb();
    try {
      const response = await app.request(
        'http://localhost/api/auth/google/authorize?action=signup&role=boarder',
        { headers: { Referer: 'http://localhost:4173/auth/signup.html' } },
        createEnv(db)
      );
      const location = response.headers.get('Location');
      const redirect = new URL(location as string);

      expect(response.status).toBe(302);
      expect(redirect.origin + redirect.pathname).toBe(
        'https://accounts.google.com/o/oauth2/v2/auth'
      );
      expect(redirect.searchParams.get('client_id')).toBe('test-google-client');
      expect(redirect.searchParams.get('scope')).toBe('openid profile email');
      expect(redirect.searchParams.get('response_type')).toBe('code');
      expect(typeof redirect.searchParams.get('state')).toBe('string');
      const stateCookie = response.headers.get('Set-Cookie');
      expect(stateCookie).toContain('google_oauth_state=');
      // Over plain http (local dev) the state cookie must not carry the Secure
      // flag (browsers can reject it on http://localhost), and it stays Lax.
      expect(stateCookie).toContain('SameSite=Lax');
      expect(stateCookie).not.toContain('Secure');
    } finally {
      await close();
    }
  });

  it('sets the OAuth state cookie to SameSite=None; Secure over https', async () => {
    const { db, close } = await createTestDb();
    try {
      const response = await app.request(
        'https://localhost/api/auth/google/authorize?action=signup&role=boarder',
        { headers: { Referer: 'https://haven-space.pages.dev/auth/signup' } },
        createEnv(db)
      );
      const stateCookie = response.headers.get('Set-Cookie');

      expect(response.status).toBe(302);
      expect(stateCookie).toContain('google_oauth_state=');
      expect(stateCookie).toContain('SameSite=None');
      expect(stateCookie).toContain('Secure');
    } finally {
      await close();
    }
  });

  it('redirects a brand-new Google email to the role chooser without creating an account', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      const { cookie, state } = await authorizeGoogleSignup(env);

      mockGoogleFetch({
        sub: 'google-sub-123',
        email: 'new.google@example.com',
        email_verified: true,
        given_name: 'Gina',
        family_name: 'Google',
        picture: 'https://example.com/gina.jpg',
      });

      const callback = await app.request(
        `http://localhost/auth/google/callback?code=google-code&state=${encodeURIComponent(state)}`,
        { headers: { Cookie: cookie } },
        env
      );
      const location = new URL(callback.headers.get('Location') as string);
      const token = pendingTokenFromRedirect(callback);
      const payload = jwtPayload(token);

      expect(callback.status).toBe(302);
      expect(location.origin + location.pathname).toBe('http://localhost:4173/auth/choose-role');
      expect(location.hash?.startsWith('#google-pending=')).toBe(true);
      expect(payload.type).toBe('google_pending');
      expect(payload.email).toBe('new.google@example.com');
      expect(payload.link).toBe(false);

      // No account row is created until the chooser completes the flow.
      const res = await pg.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM users WHERE email = $1',
        ['new.google@example.com']
      );
      expect(res.rows[0]).toEqual({ count: 0 });
    } finally {
      await close();
    }
  });

  it('completes a pending Google session as a boarder', async () => {
    const { db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      const { cookie, state } = await authorizeGoogleSignup(env);

      mockGoogleFetch({
        sub: 'google-sub-boarder',
        email: 'boarder.google@example.com',
        email_verified: true,
        given_name: 'Bo',
        family_name: 'Boarder',
      });

      const callback = await app.request(
        `http://localhost/auth/google/callback?code=google-code&state=${encodeURIComponent(state)}`,
        { headers: { Cookie: cookie } },
        env
      );
      const token = pendingTokenFromRedirect(callback);

      const complete = await postJson(
        '/auth/google/complete',
        { pendingToken: token, role: 'boarder' },
        env
      );
      const body = (await complete.json()) as {
        success: boolean;
        access_token: string;
        user: {
          email: string;
          role: string;
          boarder_status: string;
          is_verified: boolean;
          email_verified: boolean;
        };
      };

      expect(complete.status).toBe(200);
      expect(body.success).toBe(true);
      expect(typeof body.access_token).toBe('string');
      expect(body.user).toMatchObject({
        email: 'boarder.google@example.com',
        role: 'boarder',
        boarder_status: 'new',
        is_verified: true,
        email_verified: true,
      });

      const me = await app.request(
        'http://localhost/auth/me',
        { headers: authHeaders(body.access_token) },
        env
      );

      expect(me.status).toBe(200);
    } finally {
      await close();
    }
  });

  it('completes a pending Google session as a landlord with optional details', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      const { cookie, state } = await authorizeGoogleSignup(env);

      mockGoogleFetch({
        sub: 'google-sub-landlord',
        email: 'landlord.google@example.com',
        email_verified: true,
        given_name: 'Lina',
        family_name: 'Landlord',
      });

      const callback = await app.request(
        `http://localhost/auth/google/callback?code=google-code&state=${encodeURIComponent(state)}`,
        { headers: { Cookie: cookie } },
        env
      );
      const token = pendingTokenFromRedirect(callback);

      const complete = await postJson(
        '/auth/google/complete',
        {
          pendingToken: token,
          role: 'landlord',
          businessName: 'Haven Dormitory',
          businessDescription: 'Cozy rooms near the university.',
          city: 'Quezon City',
          province: 'Metro Manila',
          phoneNumber: '09171234567',
        },
        env
      );
      const body = (await complete.json()) as {
        success: boolean;
        user: {
          email: string;
          role: string;
          is_verified: boolean;
          email_verified: boolean;
          account_status: string;
          verification_status: string | null;
        };
      };

      expect(complete.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.user).toMatchObject({
        email: 'landlord.google@example.com',
        role: 'landlord',
        is_verified: false,
        email_verified: true,
        account_status: 'active',
        verification_status: 'pending',
      });

      const profileRes = await pg.query<{
        boarding_house_name: string;
        boarding_house_description: string;
        city: string;
        province: string;
      }>(
        'SELECT boarding_house_name, boarding_house_description, city, province FROM landlord_profiles'
      );
      const profile = profileRes.rows[0];
      const userRes = await pg.query<{ phone_number: string; google_id: string }>(
        'SELECT phone_number, google_id FROM users WHERE email = $1',
        ['landlord.google@example.com']
      );
      const user = userRes.rows[0];

      expect(profile.boarding_house_name).toBe('Haven Dormitory');
      expect(profile.boarding_house_description).toBe('Cozy rooms near the university.');
      expect(profile.city).toBe('Quezon City');
      expect(profile.province).toBe('Metro Manila');
      expect(user.phone_number).toBe('09171234567');
      expect(user.google_id).toBe('google-sub-landlord');
    } finally {
      await close();
    }
  });
});
