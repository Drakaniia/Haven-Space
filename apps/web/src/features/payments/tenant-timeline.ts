import type { PaymentCharge } from '@haven-space/contracts/payments';

import {
  chargeTypeLabel,
  formatPaymentDate,
  formatPeso,
  monthLabel,
  paymentMethodLabel,
} from './payments';

export type TenantTimelineKind =
  | 'charge_created'
  | 'proof_submitted'
  | 'proof_approved'
  | 'proof_rejected'
  | 'reminder_sent';

export interface TenantTimelineEvent {
  id: string;
  kind: TenantTimelineKind;
  /** Raw timestamp — the sort key, and what the drawer formats for display. */
  at: string;
  title: string;
  detail: string | null;
  tone: 'neutral' | 'info' | 'success' | 'error';
  proof_url?: string | null;
}

/**
 * The tenant drawer's payment activity timeline, derived from the tenancy's own
 * charges and submissions (D32) — one event per real record, nothing invented.
 *
 * Returned newest first; a rejection reuses `verified_at` because the schema has
 * no separate rejected timestamp (spec §22 L3).
 */
export function buildTenantTimeline(
  charges: PaymentCharge[],
  options: { viewerId?: number | null } = {}
): TenantTimelineEvent[] {
  const viewerId = options.viewerId ?? null;
  const events: TenantTimelineEvent[] = [];

  for (const charge of charges) {
    const typeLabel = chargeTypeLabel(charge.charge_type);

    const dueLine = `${formatPeso(charge.amount)} · due ${formatPaymentDate(charge.due_date)}`;
    const scheduleReason =
      charge.notes && charge.notes.startsWith('Due date kept') ? charge.notes : null;

    events.push({
      id: `charge:${charge.id}:created`,
      kind: 'charge_created',
      at: charge.created_at,
      title: charge.charge_type === 'rent' ? 'Rent charge created' : `${typeLabel} charge created`,
      detail: scheduleReason ? `${dueLine} · ${scheduleReason}` : dueLine,
      tone: 'neutral',
    });

    if (charge.reminder_sent_at) {
      events.push({
        id: `charge:${charge.id}:reminder`,
        kind: 'reminder_sent',
        at: charge.reminder_sent_at,
        title: 'Reminder sent',
        detail: `${typeLabel} for ${monthLabel(charge.due_date.slice(0, 7))}`,
        tone: 'neutral',
      });
    }

    for (const submission of charge.submissions ?? []) {
      const money = [
        formatPeso(submission.amount),
        paymentMethodLabel(submission.payment_method),
        submission.reference_number ? `Ref ${submission.reference_number}` : null,
      ]
        .filter(Boolean)
        .join(' · ');

      if (submission.status === 'pending') {
        events.push({
          id: `submission:${submission.id}:pending`,
          kind: 'proof_submitted',
          at: submission.created_at,
          title: 'Proof submitted',
          detail: money,
          tone: 'info',
          proof_url: submission.proof_url,
        });
      } else if (submission.status === 'verified') {
        events.push({
          id: `submission:${submission.id}:verified`,
          kind: 'proof_approved',
          at: submission.verified_at ?? submission.created_at,
          title: 'Payment approved',
          detail: viewerId && submission.verified_by === viewerId ? `${money} · by you` : money,
          tone: 'success',
          proof_url: submission.proof_url,
        });
      } else if (submission.status === 'rejected') {
        events.push({
          id: `submission:${submission.id}:rejected`,
          kind: 'proof_rejected',
          at: submission.verified_at ?? submission.created_at,
          title: 'Payment rejected',
          detail: submission.rejection_reason ? `Reason: ${submission.rejection_reason}` : money,
          tone: 'error',
        });
      }
    }
  }

  return events.sort((left, right) => {
    if (left.at === right.at) {
      return left.id < right.id ? 1 : -1;
    }

    return left.at < right.at ? 1 : -1;
  });
}
