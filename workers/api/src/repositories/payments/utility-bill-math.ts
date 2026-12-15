/**
 * Pure money rules for utility bills (issue #100). Everything is whole centavos so a
 * split always sums back to the bill total exactly; `payments.amount` (pesos) is only
 * written at the edge via `centsToPesos`.
 */

export const UTILITY_CATEGORIES = [
  'electricity',
  'water',
  'internet',
  'garbage',
  'maintenance',
  'other',
] as const;

export type UtilityCategory = (typeof UTILITY_CATEGORIES)[number];

export function isUtilityCategory(value: unknown): value is UtilityCategory {
  return typeof value === 'string' && (UTILITY_CATEGORIES as readonly string[]).includes(value);
}

export function pesosToCents(value: unknown): number | null {
  const amount = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    return null;
  }
  return Math.round(amount * 100);
}

export function centsToPesos(cents: number): number {
  return Math.round(cents) / 100;
}

/**
 * Equal sharing per included tenant (not per room). The leftover centavos go one
 * each to the first tenants in the given order, so shares differ by at most ₱0.01.
 */
export function splitEqually(totalCents: number, count: number): number[] {
  if (count <= 0) {
    return [];
  }
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
}

export interface OpenShareCharge {
  id: number;
  amountCents: number;
  status: string;
}

export interface ShareState {
  /** The share the tenant should owe in total after the change. */
  targetCents: number;
  /** Sum of this tenant's verified (paid) charges for the bill. */
  paidCents: number;
  /** Refunds already handed back for this bill. */
  refundedCents: number;
  /** Open (pending / awaiting_verification / overdue) charges for this bill. */
  open: OpenShareCharge[];
}

export interface ShareReconciliation {
  updates: Array<{ id: number; amountCents: number }>;
  cancels: number[];
  createCents: number;
  refundDueCents: number;
  /** True when an open charge awaiting verification would have to change. */
  blocked: boolean;
}

/**
 * Bring a tenant's charges in line with a new target share without rewriting
 * history: paid charges stay as they are, the unpaid remainder becomes one open
 * charge (an extra charge after a raise), and an overpayment becomes a refund due.
 */
export function reconcileShare(state: ShareState): ShareReconciliation {
  const netPaid = state.paidCents - state.refundedCents;
  const openTarget = Math.max(0, state.targetCents - netPaid);
  const refundDueCents = Math.max(0, netPaid - state.targetCents);
  const openTotal = state.open.reduce((sum, charge) => sum + charge.amountCents, 0);
  const result: ShareReconciliation = {
    updates: [],
    cancels: [],
    createCents: 0,
    refundDueCents,
    blocked: false,
  };

  if (openTotal === openTarget) {
    return result;
  }
  // A claim under review must be approved or rejected before its amount moves.
  if (state.open.some(charge => charge.status === 'awaiting_verification')) {
    return { ...result, blocked: true };
  }

  const [first, ...rest] = state.open;
  result.cancels = rest.map(charge => charge.id);
  if (!first) {
    result.createCents = openTarget;
  } else if (openTarget === 0) {
    result.cancels.unshift(first.id);
  } else {
    result.updates.push({ id: first.id, amountCents: openTarget });
  }
  return result;
}
