import { afterEach, describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';
import { hash } from 'bcryptjs';

import app from '../src/index';
import { runMigrations, createEnv, postCheckEmail, postJson, originalFetch } from './auth.fixtures';

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('auth routes', () => {
  it('creates a landlord from name and email alone, with no ID step', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    const env = createEnv(sqlite);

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
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM landlord_profiles').get()).toEqual({ n: 1 });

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
    expect(
      sqlite.prepare("SELECT phone_number FROM users WHERE email = 'mia@example.com'").get()
    ).toEqual({ phone_number: '09171234567' });
    expect(badPhone.status).toBe(400);
  });

  it('returns false when the email is not registered', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    const response = await postCheckEmail('new@example.com', createEnv(sqlite));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      exists: false,
      is_google_account: false,
    });
  });

  it('returns a non-Google account when a password hash exists', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    sqlite
      .prepare(
        `
          INSERT INTO users (first_name, last_name, email, password_hash, role)
          VALUES ('Bea', 'Boarder', 'boarder@example.com', '$2y$10$hash', 'boarder')
        `
      )
      .run();

    const response = await postCheckEmail('boarder@example.com', createEnv(sqlite));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      exists: true,
      is_google_account: false,
    });
  });

  it('returns a Google-only account when google_id exists and password hash is empty', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    sqlite
      .prepare(
        `
          INSERT INTO users (first_name, last_name, email, password_hash, role, google_id)
          VALUES ('Gia', 'Google', 'google@example.com', '', 'boarder', 'google-user-id')
        `
      )
      .run();

    const response = await postCheckEmail('google@example.com', createEnv(sqlite));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      exists: true,
      is_google_account: true,
    });
  });

  it('matches PHP validation errors for missing and invalid email values', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    const env = createEnv(sqlite);
    const missingResponse = await postCheckEmail('   ', env);
    const invalidResponse = await postCheckEmail('not-an-email', env);

    expect(missingResponse.status).toBe(400);
    expect(await missingResponse.json()).toEqual({ error: 'Email is required' });

    expect(invalidResponse.status).toBe(400);
    expect(await invalidResponse.json()).toEqual({ error: 'Invalid email format' });
  });

  it('rejects malformed login emails with a format error before the account lookup', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    const response = await app.request(
      'http://localhost/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email', password: 'StrongPass123' }),
      },
      createEnv(sqlite)
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Invalid email format' });
  });
});
