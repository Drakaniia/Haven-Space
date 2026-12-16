import { addMonthsClamped, monthKey, nextDueAfter, roundMoney, toDateOnly } from './helpers';
import type { ChargeDto } from './types';
import type { TrackerLastPayment } from '@haven-space/contracts/payments';

export interface TenancyRow {
  application_id: number;
  tenancy_status?: string | null;
  boarder_id: number;
  room_id: number;
  property_id: number;
  move_in_date: string;
  next_due_date: string | null;
  room_number: string | null;
  room_occupied: number | string | null;
  room_capacity: number | string | null;
  room_price: number | string | null;
  grace_days: number | string | null;
  property_title: string | null;
  boarder_first_name: string | null;
  boarder_last_name: string | null;
}

export function numeric(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);

  return Number.isFinite(parsed) ? parsed : 0;
}

export function boarderName(row: TenancyRow): string {
  return [row.boarder_first_name, row.boarder_last_name].filter(Boolean).join(' ').trim();
}

export function monthOf(date: string | null | undefined): string | null {
  return date ? monthKey(date) : null;
}

/**
 * The tenancy's next due date, in precedence order:
 *
 * 1. the **open rent cycle** — the row that actually carries the money, so the
 *    column can never contradict the charge a payment would settle;
 * 2. the stored anchor (D3), which is the truth between cycles and what the
 *    landlord's manual edit writes;
 * 3. the move-in rule rolled forward past today — the same rule the backfill
 *    uses (D20), so an unbilled tenancy never shows a past “next” date.
 *
 * In the normal case (1) and (2) are identical: every recorded payment re-anchors
 * the tenancy and shifts the open row onto it (§3.3).
 */
export function deriveNextDueDate(
  row: TenancyRow,
  openRent: ChargeDto | null,
  today: string
): string | null {
  if (openRent) {
    return toDateOnly(openRent.due_date);
  }

  if (row.next_due_date) {
    return toDateOnly(row.next_due_date);
  }

  const moveIn = toDateOnly(row.move_in_date);

  if (!moveIn) {
    return null;
  }

  const dueDay = Number(moveIn.slice(8, 10));
  let next = nextDueAfter(moveIn, dueDay);
  let guard = 0;

  while (next < today && guard < 240) {
    next = addMonthsClamped(next, 1, dueDay);
    guard += 1;
  }

  return next;
}

/**
 * The rent charge that belongs to the selected month: due that month, or paid
 * that month when the money landed early or late.
 */
export function cycleForMonth(rents: ChargeDto[], month: string | undefined): ChargeDto | null {
  if (!month) {
    return null;
  }

  const byDue = rents.find(charge => monthOf(charge.due_date) === month);

  if (byDue) {
    return byDue;
  }

  return (
    rents.find(charge => charge.stored_status === 'paid' && monthOf(charge.paid_date) === month) ??
    null
  );
}

export function searchableText(row: TenancyRow, charges: ChargeDto[]): string {
  return [
    boarderName(row),
    row.room_number ?? '',
    ...charges.map(charge => charge.reference_number ?? ''),
    ...charges.flatMap(charge => charge.submissions.map(submission => submission.reference_number)),
  ]
    .join(' ')
    .toLowerCase();
}

export function recentDue(charge: ChargeDto | null): number {
  return charge ? roundMoney(charge.amount + charge.late_fee) : 0;
}

export function lastPaymentOf(charges: ChargeDto[]): TrackerLastPayment | null {
  const paid = charges
    .filter(charge => charge.stored_status === 'paid' && charge.paid_date)
    .sort((left, right) => String(left.paid_date).localeCompare(String(right.paid_date)));
  const latest = paid.at(-1);

  if (!latest) {
    return null;
  }

  return {
    date: toDateOnly(latest.paid_date ?? latest.due_date),
    amount: latest.total_due,
    method: latest.payment_method ?? '',
    method_label: latest.payment_method_label ?? null,
  };
}
