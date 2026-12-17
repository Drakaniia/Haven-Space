import { sql } from 'drizzle-orm';
import {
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

import { properties, rooms } from './listings';
import { applications } from './tenancy';
import { users } from './users';

// Amounts are integer centavos, like utility_bills.

// One live policy per property. Tenancies copy it into policy_snapshot, so edits never touch them.
export const depositPolicies = pgTable(
  'deposit_policies',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    arrangement: text('arrangement').notNull().default('none'),
    security_deposit_cents: integer('security_deposit_cents').notNull().default(0),
    advance_rent_cents: integer('advance_rent_cents').notNull().default(0),
    description: text('description').notNull().default(''),
    rental_period_months: integer('rental_period_months'),
    deposit_refundable: boolean('deposit_refundable').notNull().default(true),
    refund_conditions: text('refund_conditions').notNull().default(''),
    permitted_deductions: jsonb('permitted_deductions')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    allow_deposit_application: boolean('allow_deposit_application').notNull().default(false),
    additional_terms: text('additional_terms').notNull().default(''),
    version: integer('version').notNull().default(1),
    updated_by: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    uniqueIndex('ux_deposit_policies_property').on(t.property_id),
    check(
      'deposit_policies_arrangement_check',
      sql`${t.arrangement} IN ('none', 'security_deposit', 'advance_rent', 'both', 'other')`
    ),
    check(
      'deposit_policies_amounts_check',
      sql`${t.security_deposit_cents} >= 0 AND ${t.advance_rent_cents} >= 0`
    ),
  ]
);

// One account per tenancy (applications row). Holds the agreed terms and the clearance status.
export const depositAccounts = pgTable(
  'deposit_accounts',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    application_id: integer('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'restrict' }),
    boarder_id: integer('boarder_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    landlord_id: integer('landlord_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    property_id: integer('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'restrict' }),
    room_id: integer('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    policy_snapshot: jsonb('policy_snapshot').$type<Record<string, unknown>>().notNull(),
    policy_version: integer('policy_version').notNull().default(1),
    clearance_status: text('clearance_status').notNull().default('not_required'),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    uniqueIndex('ux_deposit_accounts_application').on(t.application_id),
    index('idx_deposit_accounts_boarder').on(t.boarder_id, t.clearance_status),
    index('idx_deposit_accounts_property').on(t.property_id, t.clearance_status),
    check(
      'deposit_accounts_clearance_check',
      sql`${t.clearance_status} IN ('not_required', 'pending_settlement', 'for_review', 'settled', 'disputed')`
    ),
  ]
);

// Append-only. Only status/dispute/confirmation fields change after insert; amount never does.
export const depositLedgerEntries = pgTable(
  'deposit_ledger_entries',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    account_id: integer('account_id')
      .notNull()
      .references(() => depositAccounts.id, { onDelete: 'restrict' }),
    category: text('category').notNull(),
    entry_type: text('entry_type').notNull(),
    amount_cents: integer('amount_cents').notNull(),
    // Links a deduction/application/refund back to the payment entry it draws from.
    source_entry_id: integer('source_entry_id'),
    status: text('status').notNull().default('recorded'),
    entry_date: text('entry_date').notNull(),
    description: text('description').notNull(),
    related_payment_id: integer('related_payment_id'),
    period_start: text('period_start'),
    period_end: text('period_end'),
    evidence_url: text('evidence_url'),
    refund_method: text('refund_method'),
    idempotency_key: text('idempotency_key'),
    performed_by: integer('performed_by').references(() => users.id, { onDelete: 'set null' }),
    performed_by_name: text('performed_by_name'),
    dispute_deadline_at: timestamp('dispute_deadline_at', { withTimezone: true, mode: 'string' }),
    confirmed_at: timestamp('confirmed_at', { withTimezone: true, mode: 'string' }),
    disputed_at: timestamp('disputed_at', { withTimezone: true, mode: 'string' }),
    dispute_reason: text('dispute_reason'),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    index('idx_deposit_ledger_account').on(t.account_id, t.created_at),
    index('idx_deposit_ledger_source').on(t.source_entry_id),
    index('idx_deposit_ledger_refund_due')
      .on(t.dispute_deadline_at)
      .where(sql`${t.entry_type} = 'refund' AND ${t.status} = 'pending'`),
    uniqueIndex('ux_deposit_ledger_idempotency')
      .on(t.account_id, t.idempotency_key)
      .where(sql`${t.idempotency_key} IS NOT NULL`),
    check('deposit_ledger_amount_check', sql`${t.amount_cents} > 0`),
    check(
      'deposit_ledger_category_check',
      sql`${t.category} IN ('security_deposit', 'advance_rent', 'other_refundable')`
    ),
    check(
      'deposit_ledger_type_check',
      sql`${t.entry_type} IN ('payment', 'application', 'deduction', 'refund', 'adjustment_in', 'adjustment_out')`
    ),
    check(
      'deposit_ledger_status_check',
      sql`${t.status} IN ('recorded', 'pending', 'completed', 'disputed', 'voided')`
    ),
  ]
);

// Checkout settlement for a tenancy; clearance is derived from this plus the ledger.
export const depositSettlements = pgTable(
  'deposit_settlements',
  {
    id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
    account_id: integer('account_id')
      .notNull()
      .references(() => depositAccounts.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('pending_settlement'),
    outstanding_rent_cents: integer('outstanding_rent_cents').notNull().default(0),
    unpaid_utilities_cents: integer('unpaid_utilities_cents').notNull().default(0),
    unpaid_other_cents: integer('unpaid_other_cents').notNull().default(0),
    total_deductions_cents: integer('total_deductions_cents').notNull().default(0),
    total_refundable_cents: integer('total_refundable_cents').notNull().default(0),
    total_payable_cents: integer('total_payable_cents').notNull().default(0),
    settlement_date: text('settlement_date'),
    notes: text('notes'),
    evidence_url: text('evidence_url'),
    settled_by: integer('settled_by').references(() => users.id, { onDelete: 'set null' }),
    settled_at: timestamp('settled_at', { withTimezone: true, mode: 'string' }),
    created_at: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  t => [
    uniqueIndex('ux_deposit_settlements_account').on(t.account_id),
    check(
      'deposit_settlements_status_check',
      sql`${t.status} IN ('pending_settlement', 'for_review', 'settled', 'disputed')`
    ),
  ]
);
