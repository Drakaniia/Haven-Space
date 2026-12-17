import { eq, sql, type SQL } from 'drizzle-orm';

import { roommateProfiles, roommateSavedProfiles, type Database } from '../../../db';
import type { MatchProfile } from '../roommate-match';

/**
 * Roommate profiles (issue #101). Preferences live on the profile row; gender
 * and birth date are self-declared and only stored here.
 */

export interface RoommateProfileInput extends MatchProfile {
  display_name: string;
  birth_date: string;
  occupation_type: 'student' | 'working' | 'other';
  school_or_workplace: string;
  show_photo: boolean;
  smoking_strict: boolean;
  preferred_room_type: 'private' | 'shared' | 'dorm' | 'any';
  max_roommates: number;
  other_habits: string;
  about_me: string;
  is_discoverable: boolean;
  availability_status:
    | 'looking_for_room'
    | 'looking_for_roommate'
    | 'currently_boarding'
    | 'open_to_relocation'
    | 'not_looking';
  show_age: boolean;
  show_gender: boolean;
  cooking: 'frequently' | 'sometimes' | 'rarely' | null;
  interests: string[];
}

export interface RoommateProfileRow extends RoommateProfileInput {
  id: number;
  user_id: number;
  is_active: boolean;
  hidden_at: string | null;
  created_at: string;
  updated_at: string;
  /** Account avatar (uploaded, else Google). Callers drop it when show_photo is false. */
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

const profileSelect = sql`
  SELECT rp.*, COALESCE(NULLIF(u.avatar_url, ''), u.google_picture) AS avatar_url
  FROM roommate_profiles rp
  JOIN users u ON u.id = rp.user_id
`;

/** Live boarder account with a visible profile — the base rule for being seen. */
const visibleProfileClause = sql`
  rp.is_active = true
  AND rp.hidden_at IS NULL
  AND u.deleted_at IS NULL
  AND u.role = 'boarder'
  AND u.account_status NOT IN ('suspended', 'banned')
`;

/** Neither user has blocked the other. */
export function notBlockedCondition(viewerId: number, otherColumn: string): SQL {
  const other = sql.raw(otherColumn);
  return sql`
    NOT EXISTS (
      SELECT 1 FROM roommate_blocks b
      WHERE (b.blocker_id = ${viewerId} AND b.blocked_id = ${other})
         OR (b.blocked_id = ${viewerId} AND b.blocker_id = ${other})
    )
  `;
}

export async function findRoommateProfile(
  db: Database,
  userId: number
): Promise<RoommateProfileRow | null> {
  const result = await db.execute(sql`
    ${profileSelect}
    WHERE rp.user_id = ${userId} AND u.deleted_at IS NULL
    LIMIT 1
  `);

  return (result.rows[0] as unknown as RoommateProfileRow | undefined) ?? null;
}

export async function findRoommateAccountDefaults(
  db: Database,
  userId: number
): Promise<RoommateAccountDefaults | null> {
  const result = await db.execute(sql`
    SELECT u.first_name, u.last_name,
           COALESCE(NULLIF(u.avatar_url, ''), u.google_picture) AS avatar_url,
           bp.occupation, bp.move_in_date, bp.bio
    FROM users u
    LEFT JOIN boarder_profiles bp ON bp.user_id = u.id
    WHERE u.id = ${userId}
    LIMIT 1
  `);

  return (result.rows[0] as unknown as RoommateAccountDefaults | undefined) ?? null;
}

export async function upsertRoommateProfile(
  db: Database,
  userId: number,
  input: RoommateProfileInput
): Promise<void> {
  await db
    .insert(roommateProfiles)
    .values({
      user_id: userId,
      ...input,
    })
    .onConflictDoUpdate({
      target: roommateProfiles.user_id,
      set: {
        ...input,
        updated_at: sql`CURRENT_TIMESTAMP`,
      },
    });
}

export async function setRoommateProfileFlags(
  db: Database,
  userId: number,
  flags: { is_active?: boolean; is_discoverable?: boolean }
): Promise<void> {
  const patch: Record<string, unknown> = {
    updated_at: sql`CURRENT_TIMESTAMP`,
  };

  if (flags.is_active !== undefined) {
    patch.is_active = flags.is_active;
  }

  if (flags.is_discoverable !== undefined) {
    patch.is_discoverable = flags.is_discoverable;
  }

  await db.update(roommateProfiles).set(patch).where(eq(roommateProfiles.user_id, userId));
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
  savedOnly: boolean;
}

/**
 * Candidates for the discovery page before eligibility and scoring. Filters are
 * plain SQL; the strict-preference rules run in `computeMatch`.
 */
export async function listDiscoverableProfiles(
  db: Database,
  viewerId: number,
  filters: DiscoverFilters
): Promise<RoommateProfileRow[]> {
  const conditions: SQL[] = [
    sql`rp.user_id <> ${viewerId}`,
    sql`rp.is_discoverable = true`,
    // "Not looking" boarders keep their profile but leave discovery (issue #112 §4).
    sql`rp.availability_status <> 'not_looking'`,
    visibleProfileClause,
    notBlockedCondition(viewerId, 'rp.user_id'),
  ];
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
      conditions.push(sql`${sql.raw(column)} = ${value}`);
    }
  }

  // A hidden gender must not be revealed by filtering on it.
  if (filters.gender) {
    conditions.push(sql`rp.show_gender = true`);
  }

  if (filters.savedOnly) {
    conditions.push(sql`
      EXISTS (
        SELECT 1 FROM roommate_saved_profiles s
        WHERE s.user_id = ${viewerId} AND s.saved_user_id = rp.user_id
      )
    `);
  }

  if (filters.city) {
    const pattern = `%${filters.city.replace(/[\\%_]/g, char => `\\${char}`)}%`;
    conditions.push(sql`rp.preferred_city ILIKE ${pattern} ESCAPE '\\'`);
  }

  // Budget filters keep anyone whose range overlaps the requested range.
  if (filters.budgetMin !== null) {
    conditions.push(sql`rp.budget_max >= ${filters.budgetMin}`);
  }

  if (filters.budgetMax !== null) {
    conditions.push(sql`rp.budget_min <= ${filters.budgetMax}`);
  }

  if (filters.moveInBefore) {
    conditions.push(sql`rp.move_in_date <= ${filters.moveInBefore}`);
  }

  // shortcut: scores the 200 newest matches in memory; page in SQL if boarders reach thousands.
  const result = await db.execute(sql`
    ${profileSelect}
    WHERE ${sql.join(conditions, sql` AND `)}
    ORDER BY rp.updated_at DESC
    LIMIT 200
  `);

  return (result.rows as unknown as RoommateProfileRow[]) ?? [];
}

/**
 * A profile the viewer may open: visible, not blocked either way, and either
 * discoverable or already linked to the viewer by a request or connection.
 * Eligibility is checked by the caller with `computeMatch`.
 */
export async function findViewableProfile(
  db: Database,
  viewerId: number,
  targetId: number
): Promise<(RoommateProfileRow & { linked: boolean }) | null> {
  const result = await db.execute(sql`
    SELECT * FROM (
      SELECT rp.*,
             COALESCE(NULLIF(u.avatar_url, ''), u.google_picture) AS avatar_url,
             EXISTS (
               SELECT 1 FROM roommate_requests rr
               WHERE ((rr.sender_id = ${viewerId} AND rr.receiver_id = rp.user_id)
                   OR (rr.receiver_id = ${viewerId} AND rr.sender_id = rp.user_id))
                 AND (rr.status = 'pending' OR (rr.status = 'accepted' AND rr.ended_at IS NULL))
             ) AS linked
      FROM roommate_profiles rp
      JOIN users u ON u.id = rp.user_id
      WHERE rp.user_id = ${targetId}
        AND rp.user_id <> ${viewerId}
        AND ${visibleProfileClause}
        AND ${notBlockedCondition(viewerId, 'rp.user_id')}
    ) AS viewable
    WHERE (is_discoverable = true AND availability_status <> 'not_looking') OR linked = true
    LIMIT 1
  `);

  return (
    (result.rows[0] as unknown as (RoommateProfileRow & { linked: boolean }) | undefined) ?? null
  );
}

/** True when the target can receive a new request (active, not hidden, live account). */
export async function canReceiveRequests(db: Database, userId: number): Promise<boolean> {
  const result = await db.execute(sql`
    SELECT 1 AS ok
    FROM roommate_profiles rp
    JOIN users u ON u.id = rp.user_id
    WHERE rp.user_id = ${userId} AND ${visibleProfileClause}
    LIMIT 1
  `);

  return result.rows.length > 0;
}

export async function isBlockedEitherWay(db: Database, a: number, b: number): Promise<boolean> {
  const result = await db.execute(sql`
    SELECT 1 AS hit FROM roommate_blocks
    WHERE (blocker_id = ${a} AND blocked_id = ${b}) OR (blocker_id = ${b} AND blocked_id = ${a})
    LIMIT 1
  `);

  return result.rows.length > 0;
}

/** Saving is idempotent: a repeat save is a no-op, so there are never duplicates. */
export async function insertSavedRoommate(
  db: Database,
  userId: number,
  savedUserId: number
): Promise<void> {
  await db
    .insert(roommateSavedProfiles)
    .values({ user_id: userId, saved_user_id: savedUserId })
    .onConflictDoNothing();
}

export async function deleteSavedRoommate(
  db: Database,
  userId: number,
  savedUserId: number
): Promise<void> {
  await db.execute(sql`
    DELETE FROM roommate_saved_profiles
    WHERE user_id = ${userId} AND saved_user_id = ${savedUserId}
  `);
}

export async function listSavedRoommateIds(db: Database, userId: number): Promise<Set<number>> {
  const result = await db.execute(sql`
    SELECT saved_user_id FROM roommate_saved_profiles WHERE user_id = ${userId}
  `);

  return new Set(result.rows.map(row => Number((row as { saved_user_id: number }).saved_user_id)));
}
