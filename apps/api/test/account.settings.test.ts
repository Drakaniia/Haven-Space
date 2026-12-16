import { describe, expect, it } from 'vitest';

import {
  isNotificationMuted,
  mutedRecipientIds,
  saveNotificationPreferences,
} from '../src/features/account/repositories/notification-preferences';
import app from '../src/index';
import { createEnv, createTestDb, seedAccountData } from './account.fixtures';

describe('settings: sign-in method and notification preferences', () => {
  it('reports a password account as password-only', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);

      const response = await app.request(
        'http://localhost/api/users/profile',
        { headers: { 'X-User-ID': '2' } },
        createEnv(db)
      );
      const body = (await response.json()) as {
        user: {
          has_password: boolean;
          google_connected: boolean;
          password_updated_at: string | null;
        };
      };

      expect(response.status).toBe(200);
      expect(body.user.has_password).toBe(true);
      expect(body.user.google_connected).toBe(false);
      expect(body.user.password_updated_at).toBeNull();
    } finally {
      await close();
    }
  });

  it('reports a Google-only account as connected without a password', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);
      // Google signups store an empty hash plus the Google identity.
      await pg.exec(
        `UPDATE users SET password_hash = '', google_id = 'google-only-3' WHERE id = 3`
      );

      const response = await app.request(
        'http://localhost/api/users/profile',
        { headers: { 'X-User-ID': '3' } },
        createEnv(db)
      );
      const body = (await response.json()) as {
        user: { has_password: boolean; google_connected: boolean };
      };

      expect(response.status).toBe(200);
      expect(body.user.has_password).toBe(false);
      expect(body.user.google_connected).toBe(true);
    } finally {
      await close();
    }
  });

  it('reports both flags for an account that has a Google link and a password', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);
      await pg.exec(`UPDATE users SET google_id = 'google-linked-2' WHERE id = 2`);

      const response = await app.request(
        'http://localhost/api/users/profile',
        { headers: { 'X-User-ID': '2' } },
        createEnv(db)
      );
      const body = (await response.json()) as {
        user: { has_password: boolean; google_connected: boolean };
      };

      expect(body.user.has_password).toBe(true);
      expect(body.user.google_connected).toBe(true);
    } finally {
      await close();
    }
  });

  it('never exposes the password hash or Google ID', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);

      const response = await app.request(
        'http://localhost/api/users/profile',
        { headers: { 'X-User-ID': '2' } },
        createEnv(db)
      );
      const raw = await response.text();

      expect(raw).not.toContain('password_hash');
      expect(raw).not.toContain('google_id');
    } finally {
      await close();
    }
  });

  it('returns defaults without writing a row, then upserts on save', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);
      const env = createEnv(db);

      const defaults = await app.request(
        'http://localhost/api/users/notification-preferences',
        { headers: { 'X-User-ID': '2' } },
        env
      );

      expect(defaults.status).toBe(200);
      expect(await defaults.json()).toEqual({
        preferences: { application_updates: true, messages: true, announcements: false },
      });
      const count0 = await pg.query<{ total: number }>(
        'SELECT COUNT(*)::int AS total FROM notification_preferences'
      );
      expect(count0.rows[0]).toEqual({ total: 0 });

      const saved = await app.request(
        'http://localhost/api/users/notification-preferences',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
          body: JSON.stringify({ application_updates: false, messages: true, announcements: true }),
        },
        env
      );

      expect(saved.status).toBe(200);
      expect(await saved.json()).toEqual({
        preferences: { application_updates: false, messages: true, announcements: true },
      });

      const reread = await app.request(
        'http://localhost/api/users/notification-preferences',
        { headers: { 'X-User-ID': '2' } },
        env
      );
      expect(await reread.json()).toEqual({
        preferences: { application_updates: false, messages: true, announcements: true },
      });

      const secondSave = await app.request(
        'http://localhost/api/users/notification-preferences',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
          body: JSON.stringify({
            application_updates: true,
            messages: false,
            announcements: false,
          }),
        },
        env
      );
      expect(secondSave.status).toBe(200);
      const count1 = await pg.query<{ total: number }>(
        'SELECT COUNT(*)::int AS total FROM notification_preferences'
      );
      expect(count1.rows[0]).toEqual({ total: 1 });
    } finally {
      await close();
    }
  });

  it('rejects malformed preference bodies and leaves the stored row alone', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);
      const env = createEnv(db);

      const missingKey = await app.request(
        'http://localhost/api/users/notification-preferences',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
          body: JSON.stringify({ messages: true, announcements: false }),
        },
        env
      );
      expect(missingKey.status).toBe(400);

      const wrongType = await app.request(
        'http://localhost/api/users/notification-preferences',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-User-ID': '2' },
          body: JSON.stringify({
            application_updates: 'yes',
            messages: true,
            announcements: false,
          }),
        },
        env
      );
      expect(wrongType.status).toBe(400);
      const countRes = await pg.query<{ total: number }>(
        'SELECT COUNT(*)::int AS total FROM notification_preferences'
      );
      expect(countRes.rows[0]).toEqual({ total: 0 });
    } finally {
      await close();
    }
  });

  it('requires a signed-in user for notification preferences', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);
      const env = { ...createEnv(db), APP_ENV: 'production' };

      const response = await app.request(
        'http://localhost/api/users/notification-preferences',
        {},
        env
      );

      expect(response.status).toBe(401);
    } finally {
      await close();
    }
  });

  it('resolves batch mutes against the per-toggle defaults', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);

      // No rows: announcements default OFF, so both recipients are muted…
      expect(await mutedRecipientIds(db, [2, 3], 'announcements')).toEqual(new Set([2, 3]));
      // …while messages default ON, so nobody is.
      expect(await mutedRecipientIds(db, [2, 3], 'messages')).toEqual(new Set());

      // An explicit opt-in flips one recipient back on.
      await saveNotificationPreferences(db, 2, {
        application_updates: true,
        messages: true,
        announcements: true,
      });

      expect(await mutedRecipientIds(db, [2, 3], 'announcements')).toEqual(new Set([3]));
    } finally {
      await close();
    }
  });

  it('never mutes the always-on notification types', async () => {
    const { pg, db, close } = await createTestDb();
    try {
      await seedAccountData(pg);

      await saveNotificationPreferences(db, 2, {
        application_updates: false,
        messages: false,
        announcements: false,
      });

      expect(await isNotificationMuted(db, 2, 'payment_overdue')).toBe(false);
      expect(await isNotificationMuted(db, 2, 'property_invitation')).toBe(false);
      expect(await isNotificationMuted(db, 2, 'landlord_verification_approved')).toBe(false);
      expect(await isNotificationMuted(db, 2, 'message')).toBe(true);
      expect(await isNotificationMuted(db, 2, 'announcement')).toBe(true);
    } finally {
      await close();
    }
  });
});
