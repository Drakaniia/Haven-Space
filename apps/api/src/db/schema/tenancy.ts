import { sql } from 'drizzle-orm';
import {
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

import { properties, rooms } from './listings';
import { roommateRoomProposals } from './roommates';
import { users } from './users';

export const applications = pgTable(
  'applications',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    boarder_id: integer('boarder_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    landlord_id: integer('landlord_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    room_id: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    message: text('message').notNull().default(''),
    status: text('status').notNull().default('pending'),
    payment_method: text('payment_method'),
    confirmed_at: timestamp('confirmed_at', { withTimezone: true, mode: 'string' }),
    leave_request_status: text('leave_request_status').notNull().default('none'),
    leave_request_date: text('leave_request_date'),
    leave_request_reason: text('leave_request_reason'),
    intended_leave_date: text('intended_leave_date'),
    advance_amount: doublePrecision('advance_amount').notNull().default(0),
    next_due_date: text('next_due_date'),
    approved_at: timestamp('approved_at', { withTimezone: true, mode: 'string' }),
    approved_by: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approved_by_name: text('approved_by_name'),
    roommate_proposal_id: integer('roommate_proposal_id').references(
      () => roommateRoomProposals.id,
      { onDelete: 'set null' }
    ),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
  },
  t => [
    index('idx_applications_boarder_active').on(t.boarder_id, t.deleted_at, t.created_at),
    index('idx_applications_landlord_active').on(t.landlord_id, t.deleted_at, t.created_at),
    index('idx_applications_leave_request').on(t.leave_request_status, t.intended_leave_date),
    index('idx_applications_next_due').on(t.next_due_date),
    index('idx_applications_room').on(t.room_id),
    index('idx_applications_roommate_proposal')
      .on(t.roommate_proposal_id)
      .where(sql`${t.roommate_proposal_id} IS NOT NULL`),
  ]
);

export const announcements = pgTable(
  'announcements',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    landlord_id: integer('landlord_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull().default('general'),
    priority: text('priority').notNull().default('medium'),
    publish_date: text('publish_date').notNull(),
    view_count: integer('view_count').notNull().default(0),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
  },
  t => [
    index('idx_announcements_landlord').on(t.landlord_id, t.deleted_at, t.publish_date),
    index('idx_announcements_publish_date').on(t.publish_date),
  ]
);

export const announcementProperties = pgTable(
  'announcement_properties',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    announcement_id: integer('announcement_id')
      .notNull()
      .references(() => announcements.id, { onDelete: 'cascade' }),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    unique('announcement_properties_unique').on(t.announcement_id, t.property_id),
    index('idx_announcement_properties_announcement').on(t.announcement_id),
    index('idx_announcement_properties_property').on(t.property_id),
  ]
);
