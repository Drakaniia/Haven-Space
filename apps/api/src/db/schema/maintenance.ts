import { sql } from 'drizzle-orm';
import { index, integer, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

import { properties, rooms } from './listings';
import { applications } from './tenancy';
import { users } from './users';

const createdAt = () =>
  timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow();

/**
 * Boarder-reported repairs (issue #106). Fully separate from billing. Names are
 * snapshots so history survives account removal; `tenancy_id` is the confirmed
 * application the boarder reported under. Enum values are validated in code.
 */
export const maintenanceRequests = pgTable(
  'maintenance_requests',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    reference: text('reference').generatedAlwaysAs(sql`'MR-' || lpad(id::text, 6, '0')`),
    boarder_id: integer('boarder_id').references(() => users.id, { onDelete: 'set null' }),
    boarder_name: text('boarder_name').notNull(),
    tenancy_id: integer('tenancy_id').references(() => applications.id, { onDelete: 'set null' }),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'restrict' }),
    room_id: integer('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    category: text('category').notNull(),
    category_other: text('category_other'),
    location: text('location').notNull(),
    location_detail: text('location_detail'),
    description: text('description').notNull(),
    priority: text('priority').notNull(),
    status: text('status').notNull().default('submitted'),
    resolution_note: text('resolution_note'),
    rejection_reason: text('rejection_reason'),
    resolved_at: timestamp('resolved_at', { withTimezone: true, mode: 'string' }),
    created_at: createdAt(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    uniqueIndex('ux_maintenance_requests_reference').on(t.reference),
    index('idx_maintenance_requests_property_status').on(t.property_id, t.status),
    index('idx_maintenance_requests_boarder').on(t.boarder_id),
    index('idx_maintenance_requests_created').on(t.created_at),
  ]
);

export const maintenanceComments = pgTable(
  'maintenance_comments',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    request_id: integer('request_id')
      .notNull()
      .references(() => maintenanceRequests.id, { onDelete: 'cascade' }),
    author_id: integer('author_id').references(() => users.id, { onDelete: 'set null' }),
    author_name: text('author_name').notNull(),
    author_role: text('author_role').notNull(),
    body: text('body').notNull(),
    created_at: createdAt(),
  },
  t => [index('idx_maintenance_comments_request').on(t.request_id, t.created_at)]
);

export const maintenancePhotos = pgTable(
  'maintenance_photos',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    request_id: integer('request_id')
      .notNull()
      .references(() => maintenanceRequests.id, { onDelete: 'cascade' }),
    comment_id: integer('comment_id').references(() => maintenanceComments.id, {
      onDelete: 'cascade',
    }),
    file_url: text('file_url').notNull(),
    file_key: text('file_key').notNull(),
    file_name: text('file_name'),
    created_at: createdAt(),
  },
  t => [index('idx_maintenance_photos_request').on(t.request_id)]
);

export const maintenanceStatusEvents = pgTable(
  'maintenance_status_events',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    request_id: integer('request_id')
      .notNull()
      .references(() => maintenanceRequests.id, { onDelete: 'cascade' }),
    from_status: text('from_status'),
    to_status: text('to_status').notNull(),
    note: text('note'),
    actor_id: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actor_name: text('actor_name').notNull(),
    created_at: createdAt(),
  },
  t => [index('idx_maintenance_status_events_request').on(t.request_id, t.created_at)]
);
