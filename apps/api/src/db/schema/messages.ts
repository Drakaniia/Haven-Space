import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { properties } from './listings';
import { users } from './users';

export const conversations = pgTable(
  'conversations',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    title: text('title').notNull(),
    type: text('type').notNull().default('direct'),
    property_id: integer('property_id').references(() => properties.id, { onDelete: 'set null' }),
    created_by: integer('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    is_system_thread: boolean('is_system_thread').notNull().default(false),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [index('idx_conversations_property').on(t.property_id, t.type)]
);

export const conversationParticipants = pgTable(
  'conversation_participants',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    conversation_id: integer('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    user_id: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role'),
    is_active: boolean('is_active').notNull().default(true),
    last_read_at: timestamp('last_read_at', { withTimezone: true, mode: 'string' }),
    joined_at: timestamp('joined_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    unique('conversation_participants_unique').on(t.conversation_id, t.user_id),
    index('idx_conversation_participants_user').on(t.user_id, t.is_active),
  ]
);

export const messages = pgTable(
  'messages',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    conversation_id: integer('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    sender_id: integer('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message_text: text('message_text').notNull().default(''),
    has_attachment: boolean('has_attachment').notNull().default(false),
    is_read: boolean('is_read').notNull().default(false),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [index('idx_messages_conversation').on(t.conversation_id, t.created_at)]
);

export const messageThreads = pgTable(
  'message_threads',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    landlord_id: integer('landlord_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    boarder_id: integer('boarder_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    property_id: integer('property_id').references(() => properties.id, { onDelete: 'set null' }),
    created_by: integer('created_by').notNull(),
    last_message_at: timestamp('last_message_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    landlord_deleted_at: timestamp('landlord_deleted_at', { withTimezone: true, mode: 'string' }),
    boarder_deleted_at: timestamp('boarder_deleted_at', { withTimezone: true, mode: 'string' }),
    kind: text('kind').notNull().default('landlord'),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    check('message_threads_kind_check', sql`${t.kind} IN ('landlord', 'roommate')`),
    index('idx_message_threads_boarder').on(t.boarder_id, t.last_message_at),
    index('idx_message_threads_boarder_created').on(t.boarder_id, t.created_at),
    index('idx_message_threads_landlord').on(t.landlord_id, t.last_message_at),
    uniqueIndex('idx_message_threads_pair').on(t.landlord_id, t.boarder_id),
  ]
);

export const threadMessages = pgTable(
  'thread_messages',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    thread_id: integer('thread_id')
      .notNull()
      .references(() => messageThreads.id, { onDelete: 'cascade' }),
    sender_id: integer('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull().default(''),
    property_id: integer('property_id').references(() => properties.id, { onDelete: 'set null' }),
    read_at: timestamp('read_at', { withTimezone: true, mode: 'string' }),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    check('thread_messages_body_len_check', sql`length(${t.body}) <= 2000`),
    index('idx_thread_messages_thread').on(t.thread_id, t.created_at),
    index('idx_thread_messages_unread').on(t.thread_id, t.read_at),
  ]
);

export const messageAttachments = pgTable(
  'message_attachments',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    message_id: integer('message_id')
      .notNull()
      .references(() => threadMessages.id, { onDelete: 'cascade' }),
    file_url: text('file_url').notNull(),
    file_key: text('file_key'),
    display_order: integer('display_order').notNull().default(0),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [index('idx_message_attachments_message').on(t.message_id, t.display_order)]
);

export const messageBlocks = pgTable(
  'message_blocks',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    thread_id: integer('thread_id')
      .notNull()
      .references(() => messageThreads.id, { onDelete: 'cascade' }),
    blocked_by: integer('blocked_by').notNull(),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    removed_at: timestamp('removed_at', { withTimezone: true, mode: 'string' }),
  },
  t => [uniqueIndex('idx_message_blocks_active').on(t.thread_id, t.blocked_by, t.removed_at)]
);

export const messageReports = pgTable(
  'message_reports',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    thread_id: integer('thread_id')
      .notNull()
      .references(() => messageThreads.id, { onDelete: 'cascade' }),
    reported_by: integer('reported_by').notNull(),
    reason: text('reason').notNull(),
    details: text('details'),
    status: text('status').notNull().default('open'),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    reviewed_at: timestamp('reviewed_at', { withTimezone: true, mode: 'string' }),
    reviewed_by: integer('reviewed_by'),
  },
  t => [
    check(
      'message_reports_reason_check',
      sql`${t.reason} IN ('spam', 'harassment', 'off_platform_payment', 'other')`
    ),
    check('message_reports_status_check', sql`${t.status} IN ('open', 'reviewed', 'dismissed')`),
    uniqueIndex('idx_message_reports_open')
      .on(t.thread_id, t.reported_by)
      .where(sql`${t.status} = 'open'`),
    index('idx_message_reports_thread').on(t.thread_id, t.status),
  ]
);
