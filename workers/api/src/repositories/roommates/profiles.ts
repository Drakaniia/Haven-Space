/**
 * Roommate profiles (issue #101). Preferences live on the profile row; gender
 * and birth date are self-declared and only stored here.
 */
import type { MatchProfile } from '../../lib/roommate-match';

export interface RoommateProfileInput extends MatchProfile {
  display_name: string;
  birth_date: string;
  occupation_type: 'student' | 'working' | 'other';
  school_or_workplace: string;
  show_photo: number;
  preferred_room_type: 'private' | 'shared' | 'dorm' | 'any';
  max_roommates: number;
  other_habits: string;
  about_me: string;
  is_discoverable: number;
}

export interface RoommateProfileRow extends RoommateProfileInput {
  id: number;
  user_id: number;
  is_active: number;
  hidden_at: string | null;
  created_at: string;
  updated_at: string;
  /** Account avatar (uploaded, else Google). Callers drop it when show_photo = 0. */
  avatar_url: string | null;
}

export interface RoommateAccountDefaults {
  first_name: string;
  last_name: string;
  avatar_url: string | null;
  occupation: string | null;
  move_in_date: string | null;
  bio: string | null;
}

const PROFILE_FIELDS = [
  'display_name',
  'birth_date',
  'gender',
  'occupation_type',
  'school_or_workplace',
  'show_photo',
  'preferred_city',
  'budget_min',
  'budget_max',
  'preferred_roommate_gender',
  'move_in_date',
  'preferred_room_type',
  'max_roommates',
  'sleep_schedule',
  'cleanliness',
  'smoking',
  'smoking_strict',
  'environment',
  'social',
  'other_habits',
  'about_me',
  'is_discoverable',
] as const satisfies readonly (keyof RoommateProfileInput)[];

const profileSelect = `
  SELECT rp.*, COALESCE(NULLIF(u.avatar_url, ''), u.google_picture) AS avatar_url
  FROM roommate_profiles rp
  JOIN users u ON u.id = rp.user_id
`;

/** Neither user has blocked the other. Binds: viewer id twice, other column. */
export function notBlockedClause(otherColumn: string): string {
  return `
    NOT EXISTS (
      SELECT 1 FROM roommate_blocks b
      WHERE (b.blocker_id = ? AND b.blocked_id = ${otherColumn})
         OR (b.blocked_id = ? AND b.blocker_id = ${otherColumn})
    )
  `;
}

export async function findRoommateProfile(
  db: D1Database,
  userId: number
): Promise<RoommateProfileRow | null> {
  return await db
    .prepare(`${profileSelect} WHERE rp.user_id = ? AND u.deleted_at IS NULL`)
    .bind(userId)
    .first<RoommateProfileRow>();
}

export async function findRoommateAccountDefaults(
  db: D1Database,
  userId: number
): Promise<RoommateAccountDefaults | null> {
  return await db
    .prepare(
      `
        SELECT u.first_name, u.last_name,
               COALESCE(NULLIF(u.avatar_url, ''), u.google_picture) AS avatar_url,
               bp.occupation, bp.move_in_date, bp.bio
        FROM users u
        LEFT JOIN boarder_profiles bp ON bp.user_id = u.id
        WHERE u.id = ?
      `
    )
    .bind(userId)
    .first<RoommateAccountDefaults>();
}

export async function upsertRoommateProfile(
  db: D1Database,
  userId: number,
  input: RoommateProfileInput
): Promise<void> {
  const columns = PROFILE_FIELDS.join(', ');
  const placeholders = PROFILE_FIELDS.map(() => '?').join(', ');
  const updates = PROFILE_FIELDS.map(field => `${field} = excluded.${field}`).join(', ');

  await db
    .prepare(
      `
        INSERT INTO roommate_profiles (user_id, ${columns})
        VALUES (?, ${placeholders})
        ON CONFLICT(user_id) DO UPDATE SET ${updates}, updated_at = CURRENT_TIMESTAMP
      `
    )
    .bind(userId, ...PROFILE_FIELDS.map(field => input[field]))
    .run();
}

export async function setRoommateProfileFlags(
  db: D1Database,
  userId: number,
  flags: { is_active?: number; is_discoverable?: number }
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE roommate_profiles
        SET is_active = COALESCE(?, is_active),
            is_discoverable = COALESCE(?, is_discoverable),
            updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
      `
    )
    .bind(flags.is_active ?? null, flags.is_discoverable ?? null, userId)
    .run();
}

export interface DiscoverFilters {
  city: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  gender: string | null;
  occupation: string | null;
  moveInBefore: string | null;
  sleep: string | null;
  cleanliness: string | null;
  environment: string | null;
  social: string | null;
  smoking: string | null;
}

/** Live boarder account with a visible profile — the base rule for being seen. */
const visibleProfileClause = `
  rp.is_active = 1
  AND rp.hidden_at IS NULL
  AND u.deleted_at IS NULL
  AND u.role = 'boarder'
  AND u.account_status NOT IN ('suspended', 'banned')
`;

/**
 * Candidates for the discovery page before eligibility and scoring. Filters are
 * plain SQL; the strict-preference rules run in `computeMatch`.
 */
export async function listDiscoverableProfiles(
  db: D1Database,
  viewerId: number,
  filters: DiscoverFilters
): Promise<RoommateProfileRow[]> {
  const conditions = [
    'rp.user_id <> ?',
    'rp.is_discoverable = 1',
    visibleProfileClause,
    notBlockedClause('rp.user_id'),
  ];
  const binds: unknown[] = [viewerId, viewerId, viewerId];
  const exact: [string, string | null][] = [
    ['rp.gender', filters.gender],
    ['rp.occupation_type', filters.occupation],
    ['rp.sleep_schedule', filters.sleep],
    ['rp.cleanliness', filters.cleanliness],
    ['rp.environment', filters.environment],
    ['rp.social', filters.social],
    ['rp.smoking', filters.smoking],
  ];

  for (const [column, value] of exact) {
    if (value) {
      conditions.push(`${column} = ?`);
      binds.push(value);
    }
  }

  if (filters.city) {
    conditions.push("rp.preferred_city LIKE ? ESCAPE '\\'");
    binds.push(`%${filters.city.replace(/[\\%_]/g, char => `\\${char}`)}%`);
  }

  // Budget filters keep anyone whose range overlaps the requested range.
  if (filters.budgetMin !== null) {
    conditions.push('rp.budget_max >= ?');
    binds.push(filters.budgetMin);
  }

  if (filters.budgetMax !== null) {
    conditions.push('rp.budget_min <= ?');
    binds.push(filters.budgetMax);
  }

  if (filters.moveInBefore) {
    conditions.push('rp.move_in_date <= ?');
    binds.push(filters.moveInBefore);
  }

  // shortcut: scores the 200 newest matches in memory; page in SQL if boarders reach thousands.
  const result = await db
    .prepare(
      `
        ${profileSelect}
        WHERE ${conditions.join(' AND ')}
        ORDER BY rp.updated_at DESC
        LIMIT 200
      `
    )
    .bind(...binds)
    .all<RoommateProfileRow>();

  return result.results ?? [];
}

/**
 * A profile the viewer may open: visible, not blocked either way, and either
 * discoverable or already linked to the viewer by a request or connection.
 * Eligibility is checked by the caller with `computeMatch`.
 */
export async function findViewableProfile(
  db: D1Database,
  viewerId: number,
  targetId: number
): Promise<(RoommateProfileRow & { linked: number }) | null> {
  return await db
    .prepare(
      `
        SELECT * FROM (
          SELECT rp.*,
                 COALESCE(NULLIF(u.avatar_url, ''), u.google_picture) AS avatar_url,
                 EXISTS (
                   SELECT 1 FROM roommate_requests rr
                   WHERE ((rr.sender_id = ? AND rr.receiver_id = rp.user_id)
                       OR (rr.receiver_id = ? AND rr.sender_id = rp.user_id))
                     AND (rr.status = 'pending' OR (rr.status = 'accepted' AND rr.ended_at IS NULL))
                 ) AS linked
          FROM roommate_profiles rp
          JOIN users u ON u.id = rp.user_id
          WHERE rp.user_id = ?
            AND rp.user_id <> ?
            AND ${visibleProfileClause}
            AND ${notBlockedClause('rp.user_id')}
        )
        WHERE is_discoverable = 1 OR linked = 1
      `
    )
    .bind(viewerId, viewerId, targetId, viewerId, viewerId, viewerId)
    .first<RoommateProfileRow & { linked: number }>();
}

/** True when the target can receive a new request (active, not hidden, live account). */
export async function canReceiveRequests(db: D1Database, userId: number): Promise<boolean> {
  const row = await db
    .prepare(
      `
        SELECT 1 AS ok
        FROM roommate_profiles rp
        JOIN users u ON u.id = rp.user_id
        WHERE rp.user_id = ? AND ${visibleProfileClause}
      `
    )
    .bind(userId)
    .first<{ ok: number }>();

  return Boolean(row);
}

export async function isBlockedEitherWay(db: D1Database, a: number, b: number): Promise<boolean> {
  const row = await db
    .prepare(
      `
        SELECT 1 AS hit FROM roommate_blocks
        WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
      `
    )
    .bind(a, b, b, a)
    .first<{ hit: number }>();

  return Boolean(row);
}
