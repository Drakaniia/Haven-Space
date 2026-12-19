// Deposit, advance rent and settlement wire types (issue #103). Amounts are integer centavos.

export const DEPOSIT_ARRANGEMENTS = [
  'none',
  'security_deposit',
  'advance_rent',
  'both',
  'other',
] as const;
export type DepositArrangement = (typeof DEPOSIT_ARRANGEMENTS)[number];

export const DEPOSIT_CATEGORIES = ['security_deposit', 'advance_rent', 'other_refundable'] as const;
export type DepositCategory = (typeof DEPOSIT_CATEGORIES)[number];

export const DEPOSIT_ENTRY_TYPES = [
  'payment',
  'application',
  'deduction',
  'refund',
  'adjustment_in',
  'adjustment_out',
] as const;
export type DepositEntryType = (typeof DEPOSIT_ENTRY_TYPES)[number];

export const DEPOSIT_ENTRY_STATUSES = [
  'recorded',
  'pending',
  'completed',
  'disputed',
  'voided',
] as const;
export type DepositEntryStatus = (typeof DEPOSIT_ENTRY_STATUSES)[number];

export const CLEARANCE_STATUSES = [
  'not_required',
  'pending_settlement',
  'for_review',
  'settled',
  'disputed',
] as const;
export type ClearanceStatus = (typeof CLEARANCE_STATUSES)[number];

export interface DepositPolicy {
  property_id: number;
  arrangement: DepositArrangement;
  security_deposit_cents: number;
  advance_rent_cents: number;
  description: string;
  rental_period_months: number | null;
  deposit_refundable: boolean;
  refund_conditions: string;
  permitted_deductions: string[];
  allow_deposit_application: boolean;
  additional_terms: string;
  version: number;
}

/** Admin-set RA 9653 limits the policy form and every ledger write are checked against. */
export interface DepositLimits {
  enforced: boolean;
  rent_cap_cents: number;
  max_advance_months: number;
  max_deposit_months: number;
}

export interface DepositLedgerEntry {
  id: number;
  category: DepositCategory;
  entry_type: DepositEntryType;
  amount_cents: number;
  source_entry_id: number | null;
  status: DepositEntryStatus;
  entry_date: string;
  description: string;
  related_payment_id: number | null;
  period_start: string | null;
  period_end: string | null;
  evidence_url: string | null;
  refund_method: string | null;
  performed_by_name: string | null;
  dispute_deadline_at: string | null;
  confirmed_at: string | null;
  disputed_at: string | null;
  dispute_reason: string | null;
  created_at: string;
}

export interface DepositCategoryBalance {
  category: DepositCategory;
  original_cents: number;
  adjustment_in_cents: number;
  adjustment_out_cents: number;
  applied_cents: number;
  deducted_cents: number;
  refunded_cents: number;
  pending_refund_cents: number;
  remaining_cents: number;
  status: string;
}

export interface UnlinkedPayment {
  id: number;
  application_id: number;
  boarder_name: string;
  property_name: string;
  amount_cents: number;
  charge_type: 'deposit' | 'advance';
  paid_date: string;
  period_start: string | null;
  period_end: string | null;
  deposit_resolution: string | null;
}

export interface DepositAccountSummary {
  id: number;
  application_id: number;
  boarder_id: number;
  boarder_name: string;
  property_id: number;
  property_name: string;
  room_name: string | null;
  clearance_status: ClearanceStatus;
  policy_snapshot: Record<string, unknown>;
  balances: DepositCategoryBalance[];
}

export interface DepositAccountDetail extends DepositAccountSummary {
  bills: {
    id: number;
    charge_type: string;
    amount_cents: number;
    period_start: string | null;
    period_end: string | null;
  }[];
  entries: DepositLedgerEntry[];
  settlement: DepositSettlement | null;
}

export interface DepositSettlement {
  status: Exclude<ClearanceStatus, 'not_required'>;
  outstanding_rent_cents: number;
  unpaid_utilities_cents: number;
  unpaid_other_cents: number;
  total_deductions_cents: number;
  total_refundable_cents: number;
  total_payable_cents: number;
  settlement_date: string | null;
  notes: string | null;
  evidence_url: string | null;
}

export interface DepositEntryInput {
  category: DepositCategory;
  entry_type: DepositEntryType;
  amount_cents: number;
  entry_date: string;
  description: string;
  source_entry_id?: number | null;
  related_payment_id?: number | null;
  period_start?: string | null;
  period_end?: string | null;
  evidence_url?: string | null;
  refund_method?: string | null;
  idempotency_key: string;
}

export interface DeletionCheck {
  key: string;
  label: string;
  passed: boolean;
  reason: string | null;
}

export interface DeletionEligibility {
  eligible: boolean;
  clearance_status: ClearanceStatus;
  unresolved_cents: number;
  checks: DeletionCheck[];
}
