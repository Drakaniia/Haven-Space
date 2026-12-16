/**
 * Per-user notification toggles (spec `settings-signin-method` §6–§7).
 *
 * A missing row means the defaults below. The same values are the SQL column
 * defaults in migration `0023_settings_preferences`, so the implicit and
 * materialized states can never disagree.
 *
 * Only three notification types are mutable; everything else (payments,
 * property access, landlord verification) is always delivered and returns
 * `null` from `notificationCategory()`.
 */
import type { NotificationPreferences } from '@haven-space/contracts/auth';
import { and, eq, inArray, sql } from 'drizzle-orm';

import { notificationPreferences, type Database } from '../../../db';

export type NotificationPreferenceKey = 'application_updates' | 'messages' | 'announcements';

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  application_updates: true,
  messages: true,
  announcements: false,
};

const PREFERENCE_COLUMNS = {
  application_updates: notificationPreferences.application_updates,
  messages: notificationPreferences.messages,
  announcements: notificationPreferences.announcements,
} as const;

const APPLICATION_UPDATE_TYPES = new Set([
  'new_application',
  'application_accepted',
  'application_rejected',
  'booking_confirmed',
]);

/**
 * Which toggle owns a notification type, or `null` when it is always delivered.
 * Application types have no writer yet — the mapping is here so the toggle goes
 * live the moment one is added.
 */
export function notificationCategory(type: string): NotificationPreferenceKey | null {
  if (APPLICATION_UPDATE_TYPES.has(type)) {
    return 'application_updates';
  }

  if (type === 'message') {
    return 'messages';
  }

  if (type === 'announcement') {
    return 'announcements';
  }

  return null;
}

export async function findNotificationPreferences(
  db: Database,
  userId: number
): Promise<NotificationPreferences> {
  const [row] = await db
    .select({
      application_updates: notificationPreferences.application_updates,
      messages: notificationPreferences.messages,
      announcements: notificationPreferences.announcements,
    })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.user_id, userId))
    .limit(1);

  if (!row) {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }

  return {
    application_updates: Boolean(row.application_updates),
    messages: Boolean(row.messages),
    announcements: Boolean(row.announcements),
  };
}

export async function saveNotificationPreferences(
  db: Database,
  userId: number,
  preferences: NotificationPreferences
): Promise<NotificationPreferences> {
  await db
    .insert(notificationPreferences)
    .values({
      user_id: userId,
      application_updates: preferences.application_updates,
      messages: preferences.messages,
      announcements: preferences.announcements,
    })
    .onConflictDoUpdate({
      target: notificationPreferences.user_id,
      set: {
        application_updates: preferences.application_updates,
        messages: preferences.messages,
        announcements: preferences.announcements,
        updated_at: sql`CURRENT_TIMESTAMP`,
      },
    });

  return await findNotificationPreferences(db, userId);
}

/** True when the recipient has muted the toggle that owns `type`. */
export async function isNotificationMuted(
  db: Database,
  userId: number,
  type: string
): Promise<boolean> {
  const category = notificationCategory(type);

  if (!category) {
    return false;
  }

  const preferences = await findNotificationPreferences(db, userId);

  return preferences[category] === false;
}

/**
 * Recipients in `userIds` who muted `key`, in one query.
 *
 * Announcements fan out per boarder; asking per recipient would double the
 * round-trips of the send. A user with no saved row gets the default for that
 * toggle — which is ON for messages/application updates and OFF for
 * announcements — so this cannot just look for explicit `false` rows.
 */
export async function mutedRecipientIds(
  db: Database,
  userIds: number[],
  key: NotificationPreferenceKey
): Promise<Set<number>> {
  if (userIds.length === 0) {
    return new Set();
  }

  const defaultMuted = DEFAULT_NOTIFICATION_PREFERENCES[key] === false;
  const rows = await db
    .select({ user_id: notificationPreferences.user_id })
    .from(notificationPreferences)
    .where(
      and(
        eq(PREFERENCE_COLUMNS[key], defaultMuted),
        inArray(notificationPreferences.user_id, userIds)
      )
    );
  const flagged = new Set(rows.map(row => Number(row.user_id)));

  if (!defaultMuted) {
    return flagged;
  }

  // Default off: everyone is muted except the users who explicitly enabled it.
  return new Set(userIds.filter(userId => !flagged.has(Number(userId))));
}
