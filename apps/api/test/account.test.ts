import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createEnv, createTestDb, seedAccountData } from './account.fixtures';
import { createMemoryR2 } from './memory-r2';

const AVATAR_URL = /^http:\/\/localhost\/files\/public\/avatar\/2\/[0-9a-f-]+\.png$/;

describe('account, profile, password, and onboarding routes', () => {
  it('gets and updates the current user profile', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);
      const env = createEnv(db);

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
    } finally {
      await close();
    }
  });

  it('stores city and province on the landlord profile via profile update', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);
      const env = createEnv(db);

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

      const profileRes = await pg.query<{ city: string; province: string }>(
        'SELECT city, province FROM landlord_profiles WHERE user_id = 3'
      );

      expect(profileRes.rows[0]).toEqual({ city: 'Quezon City', province: 'Metro Manila' });
    } finally {
      await close();
    }
  });

  it('does not create a landlord profile row for a boarder profile update', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);
      const env = createEnv(db);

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
      const countRes = await pg.query<{ c: number }>(
        'SELECT COUNT(*)::int AS c FROM landlord_profiles WHERE user_id = 2'
      );
      expect(countRes.rows[0]).toEqual({ c: 0 });
    } finally {
      await close();
    }
  });

  it('uploads an avatar to public storage and stores the URL', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);
      const publicR2 = createMemoryR2();
      const env = createEnv(db, publicR2);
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
      const avatarUrl = expect.stringMatching(AVATAR_URL);
      expect(await response.json()).toEqual({
        message: 'Avatar uploaded successfully',
        avatar_url: avatarUrl,
        user: expect.objectContaining({ id: 2, avatar_url: avatarUrl }),
      });
      const avatarRes = await pg.query<{ avatar_url: string }>(
        'SELECT avatar_url FROM users WHERE id = 2'
      );
      expect(avatarRes.rows[0]).toEqual({ avatar_url: avatarUrl });
      expect(publicR2.keys()).toHaveLength(1);
      expect(avatarRes.rows[0].avatar_url.endsWith(`/files/public/${publicR2.keys()[0]}`)).toBe(true);
    } finally {
      await close();
    }
  });
});
