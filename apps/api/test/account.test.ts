import { describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';

import app from '../src/index';
import { createEnv, runMigrations, seedAccountData } from './account.fixtures';

describe('account, profile, password, and onboarding routes', () => {
  it('gets and updates the current user profile', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    await seedAccountData(sqlite);
    const env = createEnv(sqlite);

    const profile = await app.request(
      'http://localhost/api/users/profile',
      { headers: { 'X-User-ID': '2' } },
      env
    );
    const profileBody = (await profile.json()) as {
      user: { email: string; phone_number: string; boarder_status: string };
    };

    expect(profile.status).toBe(200);
    expect(profileBody.user.email).toBe('boarder@example.com');
    expect(profileBody.user.phone_number).toBe('09171234567');
    expect(profileBody.user.boarder_status).toBe('accepted');

    const update = await app.request(
      'http://localhost/api/users/profile',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '2',
        },
        body: JSON.stringify({
          first_name: 'Ben',
          last_name: 'Boarder',
          phone_number: '09175551234',
        }),
      },
      env
    );
    const updateBody = (await update.json()) as {
      message: string;
      user: { first_name: string; phone_number: string };
    };

    expect(update.status).toBe(200);
    expect(updateBody.message).toBe('Profile updated successfully');
    expect(updateBody.user.first_name).toBe('Ben');
    expect(updateBody.user.phone_number).toBe('09175551234');
  });

  it('stores city and province on the landlord profile via profile update', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    await seedAccountData(sqlite);
    const env = createEnv(sqlite);

    const update = await app.request(
      'http://localhost/api/users/profile',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '3',
        },
        body: JSON.stringify({
          first_name: 'Lara',
          last_name: 'Landlord',
          phone_number: '09171234567',
          city: 'Quezon City',
          province: 'Metro Manila',
        }),
      },
      env
    );
    const updateBody = (await update.json()) as {
      user: { city: string | null; province: string | null };
    };

    expect(update.status).toBe(200);
    expect(updateBody.user.city).toBe('Quezon City');
    expect(updateBody.user.province).toBe('Metro Manila');

    const profile = sqlite
      .prepare('SELECT city, province FROM landlord_profiles WHERE user_id = 3')
      .get() as { city: string; province: string };

    expect(profile).toEqual({ city: 'Quezon City', province: 'Metro Manila' });
  });

  it('does not create a landlord profile row for a boarder profile update', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    await seedAccountData(sqlite);
    const env = createEnv(sqlite);

    const update = await app.request(
      'http://localhost/api/users/profile',
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '2',
        },
        body: JSON.stringify({
          first_name: 'Ben',
          last_name: 'Boarder',
          phone_number: '09175551234',
          city: 'Manila',
          province: 'Metro Manila',
        }),
      },
      env
    );

    expect(update.status).toBe(200);
    expect(
      sqlite.prepare('SELECT COUNT(*) AS c FROM landlord_profiles WHERE user_id = 2').get() as {
        c: number;
      }
    ).toEqual({ c: 0 });
  });

  it('uploads an avatar through UploadThing and stores the URL', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    await seedAccountData(sqlite);
    const env = createEnv(sqlite, async files => [
      {
        data: {
          key: 'avatar-key',
          name: files[0].name,
          size: files[0].size,
          ufsUrl: 'https://utfs.io/f/avatar-key',
        },
        error: null,
      },
    ]);
    const form = new FormData();
    form.append('avatar', new File(['avatar-bytes'], 'avatar.png', { type: 'image/png' }));

    const response = await app.request(
      'http://localhost/api/users/avatar',
      {
        method: 'POST',
        headers: { 'X-User-ID': '2' },
        body: form,
      },
      env
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      message: 'Avatar uploaded successfully',
      avatar_url: 'https://utfs.io/f/avatar-key',
      user: expect.objectContaining({
        id: 2,
        avatar_url: 'https://utfs.io/f/avatar-key',
      }),
    });
    expect(
      sqlite.prepare('SELECT avatar_url FROM users WHERE id = 2').get() as { avatar_url: string }
    ).toEqual({ avatar_url: 'https://utfs.io/f/avatar-key' });
  });
});
