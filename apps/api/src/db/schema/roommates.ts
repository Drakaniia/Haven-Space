import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { rooms } from './listings';
import { users } from './users';

export const roommateProfiles = pgTable(
  'roommate_profiles',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    user_id: integer('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    display_name: text('display_name').notNull(),
    birth_date: text('birth_date').notNull(),
    gender: text('gender').notNull(),
    occupation_type: text('occupation_type').notNull(),
    school_or_workplace: text('school_or_workplace').notNull().default(''),
    show_photo: boolean('show_photo').notNull().default(true),
    preferred_city: text('preferred_city').notNull(),
    budget_min: integer('budget_min').notNull(),
    budget_max: integer('budget_max').notNull(),
    preferred_roommate_gender: text('preferred_roommate_gender').notNull().default('any'),
    move_in_date: text('move_in_date').notNull(),
    preferred_room_type: text('preferred_room_type').notNull().default('any'),
    max_roommates: integer('max_roommates').notNull().default(1),
    sleep_schedule: text('sleep_schedule').notNull().default('flexible'),
    cleanliness: text('cleanliness').notNull().default('flexible'),
    smoking: text('smoking').notNull().default('non_smoker'),
    smoking_strict: boolean('smoking_strict').notNull().default(false),
    environment: text('environment').notNull().default('flexible'),
    social: text('social').notNull().default('balanced'),
    other_habits: text('other_habits').notNull().default(''),
    about_me: text('about_me').notNull().default(''),
    // Issue #112: social profile. Nullable lifestyle answers mean "not shared";
    // nullable preferred_* columns mean "no preference".
    availability_status: text('availability_status').notNull().default('looking_for_roommate'),
    show_age: boolean('show_age').notNull().default(true),
    show_gender: boolean('show_gender').notNull().default(true),
    drinking: text('drinking'),
    visitors: text('visitors'),
    pets: text('pets'),
    cooking: text('cooking'),
    interests: text('interests')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    preferred_sleep_schedule: text('preferred_sleep_schedule'),
    preferred_cleanliness: text('preferred_cleanliness'),
    preferred_environment: text('preferred_environment'),
    is_active: boolean('is_active').notNull().default(true),
    is_discoverable: boolean('is_discoverable').notNull().default(true),
    hidden_at: timestamp('hidden_at', { withTimezone: true, mode: 'string' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    check('roommate_profiles_gender_check', sql`${t.gender} IN ('male', 'female', 'other')`),
    check(
      'roommate_profiles_occupation_check',
      sql`${t.occupation_type} IN ('student', 'working', 'other')`
    ),
    check('roommate_profiles_budget_min_check', sql`${t.budget_min} >= 0`),
    check('roommate_profiles_budget_max_check', sql`${t.budget_max} >= ${t.budget_min}`),
    check(
      'roommate_profiles_pref_gender_check',
      sql`${t.preferred_roommate_gender} IN ('male', 'female', 'any')`
    ),
    check(
      'roommate_profiles_pref_room_type_check',
      sql`${t.preferred_room_type} IN ('private', 'shared', 'dorm', 'any')`
    ),
    check('roommate_profiles_max_roommates_check', sql`${t.max_roommates} BETWEEN 1 AND 10`),
    check(
      'roommate_profiles_sleep_check',
      sql`${t.sleep_schedule} IN ('early', 'night', 'flexible')`
    ),
    check(
      'roommate_profiles_cleanliness_check',
      sql`${t.cleanliness} IN ('very', 'moderate', 'flexible')`
    ),
    check(
      'roommate_profiles_smoking_check',
      sql`${t.smoking} IN ('smoker', 'non_smoker', 'prefer_not_to_say')`
    ),
    check(
      'roommate_profiles_environment_check',
      sql`${t.environment} IN ('quiet', 'moderate', 'flexible')`
    ),
    check(
      'roommate_profiles_social_check',
      sql`${t.social} IN ('introverted', 'balanced', 'outgoing')`
    ),
    check(
      'roommate_profiles_availability_check',
      sql`${t.availability_status} IN ('looking_for_room', 'looking_for_roommate', 'currently_boarding', 'open_to_relocation', 'not_looking')`
    ),
    check(
      'roommate_profiles_drinking_check',
      sql`${t.drinking} IN ('never', 'occasionally', 'frequently', 'prefer_not_to_say')`
    ),
    check(
      'roommate_profiles_visitors_check',
      sql`${t.visitors} IN ('rarely', 'sometimes', 'frequently')`
    ),
    check(
      'roommate_profiles_pets_check',
      sql`${t.pets} IN ('likes_pets', 'dislikes_pets', 'has_pets', 'no_preference')`
    ),
    check(
      'roommate_profiles_cooking_check',
      sql`${t.cooking} IN ('frequently', 'sometimes', 'rarely')`
    ),
    check(
      'roommate_profiles_pref_sleep_check',
      sql`${t.preferred_sleep_schedule} IN ('early', 'night', 'flexible')`
    ),
    check(
      'roommate_profiles_pref_cleanliness_check',
      sql`${t.preferred_cleanliness} IN ('very', 'moderate', 'flexible')`
    ),
    check(
      'roommate_profiles_pref_environment_check',
      sql`${t.preferred_environment} IN ('quiet', 'moderate', 'flexible')`
    ),
    index('idx_roommate_profiles_discover').on(t.is_active, t.is_discoverable, t.hidden_at),
  ]
);

export const roommateBlocks = pgTable(
  'roommate_blocks',
  {
    blocker_id: integer('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blocked_id: integer('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    primaryKey({ columns: [t.blocker_id, t.blocked_id] }),
    check('roommate_blocks_self_check', sql`${t.blocker_id} <> ${t.blocked_id}`),
    index('idx_roommate_blocks_blocked').on(t.blocked_id),
  ]
);

/** Bookmarks (issue #112 §8): private to the saver, never notified. */
export const roommateSavedProfiles = pgTable(
  'roommate_saved_profiles',
  {
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    saved_user_id: integer('saved_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    primaryKey({ columns: [t.user_id, t.saved_user_id] }),
    check('roommate_saved_profiles_self_check', sql`${t.user_id} <> ${t.saved_user_id}`),
    index('idx_roommate_saved_profiles_saved').on(t.saved_user_id),
  ]
);

export const roommateReports = pgTable(
  'roommate_reports',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    reporter_id: integer('reporter_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reported_id: integer('reported_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    details: text('details').notNull().default(''),
    status: text('status').notNull().default('open'),
    resolved_by: integer('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    resolved_at: timestamp('resolved_at', { withTimezone: true, mode: 'string' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    check(
      'roommate_reports_reason_check',
      sql`${t.reason} IN ('fake_profile', 'harassment', 'inappropriate', 'scam', 'other')`
    ),
    check('roommate_reports_status_check', sql`${t.status} IN ('open', 'dismissed', 'actioned')`),
    check('roommate_reports_self_check', sql`${t.reporter_id} <> ${t.reported_id}`),
    uniqueIndex('idx_roommate_reports_open')
      .on(t.reporter_id, t.reported_id)
      .where(sql`${t.status} = 'open'`),
    index('idx_roommate_reports_status').on(t.status, t.created_at),
  ]
);

export const roommateRequests = pgTable(
  'roommate_requests',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    sender_id: integer('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    receiver_id: integer('receiver_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message: text('message').notNull().default(''),
    status: text('status').notNull().default('pending'),
    responded_at: timestamp('responded_at', { withTimezone: true, mode: 'string' }),
    ended_at: timestamp('ended_at', { withTimezone: true, mode: 'string' }),
    ended_by: integer('ended_by').references(() => users.id, { onDelete: 'set null' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    check(
      'roommate_requests_status_check',
      sql`${t.status} IN ('pending', 'accepted', 'rejected', 'cancelled')`
    ),
    check('roommate_requests_self_check', sql`${t.sender_id} <> ${t.receiver_id}`),
    uniqueIndex('idx_roommate_requests_active_pair')
      .on(
        sql`LEAST(${t.sender_id}, ${t.receiver_id})`,
        sql`GREATEST(${t.sender_id}, ${t.receiver_id})`
      )
      .where(sql`${t.status} = 'pending' OR (${t.status} = 'accepted' AND ${t.ended_at} IS NULL)`),
    index('idx_roommate_requests_receiver').on(t.receiver_id, t.status),
    index('idx_roommate_requests_sender').on(t.sender_id, t.status),
  ]
);

export const roommateRoomProposals = pgTable(
  'roommate_room_proposals',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    connection_id: integer('connection_id')
      .notNull()
      .references(() => roommateRequests.id, { onDelete: 'cascade' }),
    room_id: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    proposed_by: integer('proposed_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message: text('message').notNull().default(''),
    status: text('status').notNull().default('pending'),
    responded_at: timestamp('responded_at', { withTimezone: true, mode: 'string' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    check(
      'roommate_room_proposals_status_check',
      sql`${t.status} IN ('pending', 'accepted', 'declined', 'cancelled')`
    ),
    uniqueIndex('idx_roommate_proposals_pending')
      .on(t.connection_id, t.room_id)
      .where(sql`${t.status} = 'pending'`),
  ]
);
