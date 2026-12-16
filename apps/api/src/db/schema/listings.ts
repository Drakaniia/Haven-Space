import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { users } from './users';

export const addresses = pgTable(
  'addresses',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    address_line_1: text('address_line_1').notNull().default(''),
    city: text('city').notNull().default(''),
    province: text('province').notNull().default(''),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
  },
  t => [index('idx_addresses_city_province').on(t.city, t.province)]
);

export const properties = pgTable(
  'properties',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    landlord_id: integer('landlord_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    address_id: integer('address_id').references(() => addresses.id, { onDelete: 'set null' }),
    title: text('title').notNull().default(''),
    description: text('description').notNull().default(''),
    property_type: text('property_type').notNull().default('boarding-house'),
    price: doublePrecision('price').notNull().default(0),
    deposit: doublePrecision('deposit').notNull().default(0),
    advance: text('advance').notNull().default('None'),
    min_stay: text('min_stay').notNull().default(''),
    house_rules: jsonb('house_rules'),
    gender_preference: text('gender_preference').notNull().default('any'),
    property_rules: text('property_rules').notNull().default(''),
    status: text('status').notNull().default('available'),
    listing_moderation_status: text('listing_moderation_status').notNull().default('pending'),
    late_fee_amount: doublePrecision('late_fee_amount').notNull().default(500),
    late_fee_grace_days: integer('late_fee_grace_days').notNull().default(3),
    electricity_cost: doublePrecision('electricity_cost').notNull().default(0),
    water_cost: doublePrecision('water_cost').notNull().default(0),
    internet_cost: doublePrecision('internet_cost').notNull().default(0),
    late_fee_enabled: boolean('late_fee_enabled').notNull().default(true),
    late_fee_type: text('late_fee_type').notNull().default('fixed'),
    late_fee_percent: doublePrecision('late_fee_percent').notNull().default(0),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
  },
  t => [
    index('idx_properties_public_location').on(
      t.address_id,
      t.listing_moderation_status,
      t.deleted_at
    ),
  ]
);

export const propertyPhotos = pgTable(
  'property_photos',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    photo_url: text('photo_url').notNull(),
    is_cover: boolean('is_cover').notNull().default(false),
    display_order: integer('display_order').notNull().default(0),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [index('idx_property_photos_property_order').on(t.property_id, t.display_order)]
);

export const amenities = pgTable(
  'amenities',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    amenity_name: text('amenity_name').notNull(),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [index('idx_amenities_property').on(t.property_id)]
);

export const rooms = pgTable(
  'rooms',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    landlord_id: integer('landlord_id').references(() => users.id, { onDelete: 'set null' }),
    room_number: text('room_number'),
    room_type: text('room_type'),
    title: text('title'),
    description: text('description'),
    price: doublePrecision('price').notNull().default(0),
    deposit: doublePrecision('deposit').notNull().default(0),
    capacity: integer('capacity').notNull().default(1),
    size: doublePrecision('size'),
    status: text('status').notNull().default('available'),
    occupied: integer('occupied').notNull().default(0),
    advance_payment: doublePrecision('advance_payment'),
    floor_number: text('floor_number'),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
  },
  t => [index('idx_rooms_property_active').on(t.property_id, t.deleted_at, t.status)]
);

export const roomPhotos = pgTable(
  'room_photos',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    room_id: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    photo_url: text('photo_url').notNull(),
    is_cover: boolean('is_cover').notNull().default(false),
    display_order: integer('display_order').notNull().default(0),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [index('idx_room_photos_room_order').on(t.room_id, t.display_order)]
);

export const savedListings = pgTable(
  'saved_listings',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    boarder_id: integer('boarder_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    room_id: integer('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    saved_at: timestamp('saved_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
  },
  t => [
    index('idx_saved_listings_boarder_saved').on(t.boarder_id, t.saved_at),
    index('idx_saved_listings_property').on(t.property_id),
    uniqueIndex('idx_saved_listings_unique_boarder_property').on(t.boarder_id, t.property_id),
  ]
);

export const propertyInvitations = pgTable(
  'property_invitations',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    invitee_id: integer('invitee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    invited_by: integer('invited_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'),
    accepted_at: timestamp('accepted_at', { withTimezone: true, mode: 'string' }),
    rejected_at: timestamp('rejected_at', { withTimezone: true, mode: 'string' }),
    revoked_at: timestamp('revoked_at', { withTimezone: true, mode: 'string' }),
    revoked_by: integer('revoked_by').references(() => users.id, { onDelete: 'set null' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    deleted_at: timestamp('deleted_at', { withTimezone: true, mode: 'string' }),
  },
  t => [
    check(
      'property_invitations_status_check',
      sql`${t.status} IN ('pending', 'accepted', 'rejected', 'revoked')`
    ),
    index('idx_property_invitations_invitee').on(t.invitee_id, t.status, t.deleted_at),
    index('idx_property_invitations_property').on(t.property_id, t.status, t.deleted_at),
    uniqueIndex('ux_property_invitations_pending')
      .on(t.property_id, t.invitee_id)
      .where(sql`${t.status} = 'pending' AND ${t.deleted_at} IS NULL`),
  ]
);

export const propertyAccess = pgTable(
  'property_access',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    landlord_id: integer('landlord_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    granted_by: integer('granted_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    invitation_id: integer('invitation_id').references(() => propertyInvitations.id, {
      onDelete: 'set null',
    }),
    granted_at: timestamp('granted_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    removed_at: timestamp('removed_at', { withTimezone: true, mode: 'string' }),
    removed_by: integer('removed_by').references(() => users.id, { onDelete: 'set null' }),
  },
  t => [
    index('idx_property_access_landlord').on(t.landlord_id, t.removed_at),
    index('idx_property_access_property').on(t.property_id, t.removed_at),
    uniqueIndex('ux_property_access_active')
      .on(t.property_id, t.landlord_id)
      .where(sql`${t.removed_at} IS NULL`),
  ]
);
