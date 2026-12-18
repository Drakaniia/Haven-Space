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
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { properties, rooms } from './listings';
import { applications } from './tenancy';
import { users } from './users';

export const paidAmenities = pgTable(
  'paid_amenities',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    icon: text('icon').notNull().default('sparkles'),
    billing_model: text('billing_model').notNull(),
    price: doublePrecision('price').notNull().default(0),
    unit_label: text('unit_label').notNull().default('unit'),
    is_metered: boolean('is_metered').notNull().default(false),
    is_included: boolean('is_included').notNull().default(false),
    max_slots: integer('max_slots'),
    allow_boarder_request: boolean('allow_boarder_request').notNull().default(true),
    is_active: boolean('is_active').notNull().default(true),
    created_by: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    check(
      'paid_amenities_billing_model_check',
      sql`${t.billing_model} IN ('monthly', 'per_use', 'one_time')`
    ),
    index('idx_paid_amenities_property').on(t.property_id, t.is_active),
  ]
);

export const tenancyAmenities = pgTable(
  'tenancy_amenities',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    paid_amenity_id: integer('paid_amenity_id')
      .notNull()
      .references(() => paidAmenities.id, { onDelete: 'cascade' }),
    application_id: integer('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    boarder_id: integer('boarder_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    room_id: integer('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    quantity: integer('quantity').notNull().default(1),
    unit_price_snapshot: doublePrecision('unit_price_snapshot').notNull(),
    billing_model_snapshot: text('billing_model_snapshot').notNull(),
    anchor_day: integer('anchor_day'),
    next_bill_date: text('next_bill_date'),
    last_billed_date: text('last_billed_date'),
    notes: text('notes'),
    rejection_reason: text('rejection_reason'),
    requested_by: integer('requested_by'),
    approved_by: integer('approved_by'),
    approved_at: timestamp('approved_at', { withTimezone: true, mode: 'string' }),
    cancelled_at: timestamp('cancelled_at', { withTimezone: true, mode: 'string' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    check(
      'tenancy_amenities_status_check',
      sql`${t.status} IN ('pending_approval', 'active', 'rejected', 'cancelled', 'completed')`
    ),
    check(
      'tenancy_amenities_billing_model_check',
      sql`${t.billing_model_snapshot} IN ('monthly', 'per_use', 'one_time')`
    ),
    index('idx_tenancy_amenities_app_status').on(t.application_id, t.status),
    index('idx_tenancy_amenities_catalog').on(t.paid_amenity_id, t.status),
    index('idx_tenancy_amenities_due').on(t.status, t.billing_model_snapshot, t.next_bill_date),
  ]
);

export const utilityBills = pgTable(
  'utility_bills',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    category: text('category').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    total_cents: integer('total_cents').notNull().default(0),
    period_start: text('period_start').notNull(),
    period_end: text('period_end').notNull(),
    due_date: text('due_date').notNull(),
    room_ids: jsonb('room_ids')
      .$type<number[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    allocation_method: text('allocation_method').notNull().default('equal'),
    collection_mode: text('collection_mode').notNull().default('both'),
    image_url: text('image_url'),
    status: text('status').notNull().default('draft'),
    cancel_reason: text('cancel_reason'),
    created_by: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    published_at: timestamp('published_at', { withTimezone: true, mode: 'string' }),
    cancelled_at: timestamp('cancelled_at', { withTimezone: true, mode: 'string' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [index('idx_utility_bills_property').on(t.property_id, t.status, t.due_date)]
);

export const utilityBillTenants = pgTable(
  'utility_bill_tenants',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    bill_id: integer('bill_id')
      .notNull()
      .references(() => utilityBills.id, { onDelete: 'cascade' }),
    boarder_id: integer('boarder_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    application_id: integer('application_id').notNull(),
    room_id: integer('room_id').notNull(),
    included: boolean('included').notNull().default(true),
    exclusion_reason: text('exclusion_reason'),
    amount_cents: integer('amount_cents').notNull().default(0),
    collected: boolean('collected').notNull().default(false),
    refunded_cents: integer('refunded_cents').notNull().default(0),
  },
  t => [
    unique('utility_bill_tenants_unique').on(t.bill_id, t.boarder_id),
    index('idx_utility_bill_tenants_boarder').on(t.boarder_id, t.bill_id),
  ]
);

export const utilityBillEvents = pgTable(
  'utility_bill_events',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    bill_id: integer('bill_id')
      .notNull()
      .references(() => utilityBills.id, { onDelete: 'cascade' }),
    actor_id: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    details: jsonb('details')
      .notNull()
      .default(sql`'{}'::jsonb`),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [index('idx_utility_bill_events_bill').on(t.bill_id, t.created_at)]
);

export const payments = pgTable(
  'payments',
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
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    amount: doublePrecision('amount').notNull(),
    late_fee: doublePrecision('late_fee').notNull().default(0),
    due_date: text('due_date').notNull(),
    paid_date: timestamp('paid_date', { withTimezone: true, mode: 'string' }),
    status: text('status').notNull().default('pending'),
    payment_method: text('payment_method'),
    reference_number: text('reference_number'),
    notes: text('notes'),
    reminder_sent_at: timestamp('reminder_sent_at', { withTimezone: true, mode: 'string' }),
    application_id: integer('application_id'),
    charge_type: text('charge_type').notNull().default('rent'),
    description: text('description'),
    period_start: text('period_start'),
    period_end: text('period_end'),
    generation_key: text('generation_key'),
    due_soon_reminded_at: timestamp('due_soon_reminded_at', { withTimezone: true, mode: 'string' }),
    created_by: integer('created_by'),
    deposit_resolution: text('deposit_resolution'),
    deposit_resolution_amount: doublePrecision('deposit_resolution_amount'),
    deposit_resolution_reason: text('deposit_resolution_reason'),
    payment_method_label: text('payment_method_label'),
    overdue_notified_at: timestamp('overdue_notified_at', { withTimezone: true, mode: 'string' }),
    paid_amenity_id: integer('paid_amenity_id'),
    tenancy_amenity_id: integer('tenancy_amenity_id'),
    amenity_usage_log_id: integer('amenity_usage_log_id'),
    utility_bill_id: integer('utility_bill_id').references(() => utilityBills.id),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    index('idx_payments_application').on(t.application_id, t.status),
    index('idx_payments_boarder_status').on(t.boarder_id, t.status),
    index('idx_payments_due_date').on(t.due_date),
    uniqueIndex('idx_payments_generation_key')
      .on(t.generation_key)
      .where(sql`${t.generation_key} IS NOT NULL`),
    index('idx_payments_landlord_status').on(t.landlord_id, t.status),
    index('idx_payments_utility_bill').on(t.utility_bill_id, t.boarder_id),
  ]
);

export const paymentSubmissions = pgTable(
  'payment_submissions',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    payment_id: integer('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'cascade' }),
    submitted_by: integer('submitted_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    amount: doublePrecision('amount').notNull(),
    payment_method: text('payment_method').notNull(),
    payment_method_label: text('payment_method_label'),
    reference_number: text('reference_number').notNull(),
    proof_url: text('proof_url'),
    notes: text('notes'),
    status: text('status').notNull().default('pending'),
    verified_by: integer('verified_by').references(() => users.id, { onDelete: 'set null' }),
    verified_at: timestamp('verified_at', { withTimezone: true, mode: 'string' }),
    rejection_reason: text('rejection_reason'),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    index('idx_payment_submissions_payment').on(t.payment_id, t.created_at),
    index('idx_payment_submissions_status').on(t.status, t.created_at),
  ]
);

export const amenityUsageLogs = pgTable(
  'amenity_usage_logs',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    paid_amenity_id: integer('paid_amenity_id')
      .notNull()
      .references(() => paidAmenities.id, { onDelete: 'cascade' }),
    application_id: integer('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    boarder_id: integer('boarder_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    payment_id: integer('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    status: text('status').notNull(),
    quantity: doublePrecision('quantity').notNull(),
    unit_price_snapshot: doublePrecision('unit_price_snapshot').notNull(),
    previous_reading: doublePrecision('previous_reading'),
    current_reading: doublePrecision('current_reading'),
    total_amount: doublePrecision('total_amount').notNull(),
    usage_date: text('usage_date').notNull(),
    notes: text('notes'),
    rejection_reason: text('rejection_reason'),
    logged_by: integer('logged_by').notNull(),
    reviewed_by: integer('reviewed_by'),
    reviewed_at: timestamp('reviewed_at', { withTimezone: true, mode: 'string' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    check(
      'amenity_usage_logs_status_check',
      sql`${t.status} IN ('pending_approval', 'posted', 'rejected')`
    ),
    index('idx_amenity_usage_app').on(t.application_id, t.created_at),
    index('idx_amenity_usage_property_status').on(t.property_id, t.status, t.created_at),
  ]
);
