import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    first_name: text('first_name').notNull().default(''),
    last_name: text('last_name').notNull().default(''),
    email: text('email').notNull(),
    password_hash: text('password_hash').notNull().default(''),
    role: text('role').notNull().default('boarder'),
    google_id: text('google_id').unique(),
    google_picture: text('google_picture'),
    is_verified: boolean('is_verified').notNull().default(false),
    email_verified: boolean('email_verified').notNull().default(false),
    account_status: text('account_status').notNull().default('active'),
    boarder_status: text('boarder_status'),
    phone_number: text('phone_number'),
    avatar_url: text('avatar_url'),
    password_updated_at: timestamp('password_updated_at', { withTimezone: true, mode: 'string' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
    anonymized_at: timestamp('anonymized_at', { withTimezone: true, mode: 'string' }),
  },
  t => [
    check('users_role_check', sql`${t.role} IN ('boarder', 'landlord', 'admin')`),
    uniqueIndex('idx_users_email_unique').on(sql`lower(${t.email})`),
    index('idx_users_email_active')
      .on(t.email)
      .where(sql`${t.deleted_at} IS NULL`),
  ]
);

export const boarderProfiles = pgTable(
  'boarder_profiles',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    user_id: integer('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    bio: text('bio').notNull().default(''),
    occupation: text('occupation').notNull().default(''),
    move_in_date: text('move_in_date').notNull().default('1970-01-01'),
    onboarding_dismissed_at: timestamp('onboarding_dismissed_at', {
      withTimezone: true,
      mode: 'string',
    }),
    onboarding_completed_at: timestamp('onboarding_completed_at', {
      withTimezone: true,
      mode: 'string',
    }),
    emergency_contact_name: text('emergency_contact_name'),
    emergency_contact_phone: text('emergency_contact_phone'),
    search_preferences: jsonb('search_preferences'),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [index('idx_boarder_profiles_user').on(t.user_id)]
);

export const landlordProfiles = pgTable(
  'landlord_profiles',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    user_id: integer('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    boarding_house_name: text('boarding_house_name').notNull().default(''),
    boarding_house_description: text('boarding_house_description').notNull().default(''),
    property_type: text('property_type').notNull().default('Single unit'),
    total_rooms: integer('total_rooms').notNull().default(0),
    available_rooms: integer('available_rooms').notNull().default(0),
    welcome_message: text('welcome_message').notNull().default(''),
    house_rules_file_url: text('house_rules_file_url'),
    house_rules_file_name: text('house_rules_file_name'),
    house_rules_file_size: integer('house_rules_file_size'),
    city: text('city'),
    province: text('province'),
    business_bio: text('business_bio'),
    contact_number: text('contact_number'),
    avatar_url: text('avatar_url'),
    stripe_connect_id: text('stripe_connect_id'),
    verification_status: text('verification_status').default('pending'),
    verification_reviewed_at: timestamp('verification_reviewed_at', {
      withTimezone: true,
      mode: 'string',
    }),
    verification_reviewed_by: integer('verification_reviewed_by'),
    verification_note: text('verification_note'),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    index('idx_landlord_profiles_boarding_house_name').on(t.boarding_house_name),
    index('idx_landlord_profiles_user').on(t.user_id),
  ]
);

export const landlordVerificationDocuments = pgTable(
  'landlord_verification_documents',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    document_type: text('document_type').notNull(),
    file_url: text('file_url').notNull(),
    file_key: text('file_key'),
    file_name: text('file_name').notNull(),
    file_size: integer('file_size'),
    file_type: text('file_type'),
    uploaded_at: timestamp('uploaded_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
  },
  t => [
    uniqueIndex('idx_landlord_verification_documents_slot')
      .on(t.user_id, t.document_type)
      .where(sql`${t.deleted_at} IS NULL`),
    index('idx_landlord_verification_documents_user').on(t.user_id, t.deleted_at),
  ]
);

export const passwordResetRequests = pgTable(
  'password_reset_requests',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    reset_code: text('reset_code').notNull(),
    expires_at: bigint('expires_at', { mode: 'number' }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    is_used: boolean('is_used').notNull().default(false),
    used_at: bigint('used_at', { mode: 'number' }),
    created_at: bigint('created_at', { mode: 'number' }).notNull(),
    updated_at: bigint('updated_at', { mode: 'number' }),
  },
  t => [index('idx_password_reset_active').on(t.user_id, t.is_used, t.expires_at)]
);

export const notificationPreferences = pgTable('notification_preferences', {
  user_id: integer('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  application_updates: boolean('application_updates').notNull().default(true),
  messages: boolean('messages').notNull().default(true),
  announcements: boolean('announcements').notNull().default(false),
  created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .defaultNow(),
  updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .defaultNow(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull().default(''),
    metadata: jsonb('metadata'),
    is_read: boolean('is_read').notNull().default(false),
    read_at: timestamp('read_at', { withTimezone: true, mode: 'string' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
  },
  t => [
    index('idx_notifications_user_active').on(t.user_id, t.deleted_at, t.created_at),
    index('idx_notifications_user_unread').on(t.user_id, t.is_read, t.deleted_at),
  ]
);

export const platformSettings = pgTable('platform_settings', {
  setting_key: text('setting_key').primaryKey(),
  setting_value: text('setting_value').notNull().default(''),
  created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .defaultNow(),
  updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .defaultNow(),
});

export const adminAuditLog = pgTable(
  'admin_audit_log',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    actor_id: integer('actor_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    entity: text('entity').notNull(),
    ids_json: jsonb('ids_json').notNull(),
    action: text('action').notNull(),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    index('idx_admin_audit_actor').on(t.actor_id, t.created_at),
    index('idx_admin_audit_entity').on(t.entity, t.created_at),
  ]
);
