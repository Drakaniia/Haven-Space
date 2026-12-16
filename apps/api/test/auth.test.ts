import { afterEach, describe, expect, it } from 'vitest';

import app from '../src/index';
import { createTestDb, createEnv, postCheckEmail, postJson, originalFetch } from './auth.fixtures';

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('auth routes', () => {
  it('creates a landlord from name and email alone, with no ID step', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      const env = createEnv(db);

      const minimal = await postJson(
        '/auth/register',
        {
          firstName: 'Lara',
          lastName: 'Owner',
          email: 'lara@example.com',
          password: 'StrongPass123',
          role: 'landlord',
        },
        env
      );
      const body = (await minimal.json()) as {
        message: string;
        user: { account_status: string; is_verified: boolean };
      };

      expect(minimal.status).toBe(200);
      expect(body.message).toBe(
        'Your account is created right away. Verification can be completed later from your dashboard.'
      );
      expect(body.user).toMatchObject({ account_status: 'active', is_verified: false });
      const countRes = await pg.query<{ n: number }>(
        'SELECT COUNT(*)::int AS n FROM landlord_profiles'
      );
      expect(countRes.rows[0]).toEqual({ n: 1 });

      const withHouse = await postJson(
        '/auth/register',
        {
          firstName: 'Mia',
          lastName: 'Owner',
          email: 'mia@example.com',
          password: 'StrongPass123',
          role: 'landlord',
          businessName: 'Mia Dorm',
          city: 'Malaybalay',
          province: 'Bukidnon',
          phoneNumber: '09171234567',
        },
        env
      );
      const badPhone = await postJson(
        '/auth/register',
        {
          firstName: 'Ned',
          lastName: 'Owner',
          email: 'ned@example.com',
          password: 'StrongPass123',
          role: 'landlord',
          phoneNumber: '123',
        },
        env
      );

      expect(withHouse.status).toBe(200);
      const phoneRes = await pg.query<{ phone_number: string }>(
        "SELECT phone_number FROM users WHERE email = 'mia@example.com'"
      );
      expect(phoneRes.rows[0]).toEqual({ phone_number: '09171234567' });
      expect(badPhone.status).toBe(400);
    } finally {
      await close();
    }
  });

  it('returns false when the email is not registered', async () => {
    const { db, close } = await createTestDb();
    try {
      const response = await postCheckEmail('new@example.com', createEnv(db));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        exists: false,
        is_google_account: false,
      });
    } finally {
      await close();
    }
  });

  it('returns a non-Google account when a password hash exists', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(`
        INSERT INTO users (first_name, last_name, email, password_hash, role)
        VALUES ('Bea', 'Boarder', 'boarder@example.com', '$2y$10$hash', 'boarder')
      `);

      const response = await postCheckEmail('boarder@example.com', createEnv(db));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        exists: true,
        is_google_account: false,
      });
    } finally {
      await close();
    }
  });

  it('returns a Google-only account when google_id exists and password hash is empty', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await pg.exec(`
        INSERT INTO users (first_name, last_name, email, password_hash, role, google_id)
        VALUES ('Gia', 'Google', 'google@example.com', '', 'boarder', 'google-user-id')
      `);

      const response = await postCheckEmail('google@example.com', createEnv(db));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        exists: true,
        is_google_account: true,
      });
    } finally {
      await close();
    }
  });

  it('matches PHP validation errors for missing and invalid email values', async () => {
    const { db, close } = await createTestDb();
    try {
      const env = createEnv(db);
      const missingResponse = await postCheckEmail('   ', env);
      const invalidResponse = await postCheckEmail('not-an-email', env);

      expect(missingResponse.status).toBe(400);
      expect(await missingResponse.json()).toEqual({ error: 'Email is required' });

      expect(invalidResponse.status).toBe(400);
      expect(await invalidResponse.json()).toEqual({ error: 'Invalid email format' });
    } finally {
      await close();
    }
  });

  it('rejects malformed login emails with a format error before the account lookup', async () => {
    const { db, close } = await createTestDb();
    try {
      const response = await app.request(
        'http://localhost/auth/login',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'not-an-email', password: 'StrongPass123' }),
        },
        createEnv(db)
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'Invalid email format' });
    } finally {
      await close();
    }
  });
});
