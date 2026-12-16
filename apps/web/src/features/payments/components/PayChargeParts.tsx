import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { getBoarderPayments } from '../payments.api';
import { useAuth } from '../../auth/auth-context';
import {
  chargeTypeLabel,
  formatPaymentDate,
  formatPeso,
  isChargeOpen,
  paymentMethodLabel,
  paymentStatusMeta,
} from '../payments';
import type { PaymentCharge } from '@haven-space/contracts/payments';

/** How a submission's proof reads: cash has no reference. */
export function submissionRef(submission: { payment_method: string; reference_number: string }) {
  return submission.payment_method === 'cash' || !submission.reference_number
    ? 'Paid in person'
    : `Ref ${submission.reference_number}`;
}

/** Fallback when the page is opened without a charge: pick an open one. */
export function ChooseCharge() {
  const { token } = useAuth();
  const ledger = useQuery({
    queryKey: ['boarder-payments'],
    queryFn: () => getBoarderPayments(token!),
    enabled: Boolean(token),
  });

  const openCharges = (ledger.data?.data.charges ?? []).filter(isChargeOpen);

  if (ledger.isLoading) {
    return (
      <div aria-busy="true" className="flex flex-col gap-3">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
      </div>
    );
  }

  if (openCharges.length === 0) {
    return (
      <EmptyState
        icon="payment"
        title="Nothing to pay"
        description="Every charge on your ledger is settled."
        action={
          <Link to="/boarder/payments" className={buttonClasses({ variant: 'outline' })}>
            Back to payments
          </Link>
        }
      />
    );
  }

  return (
    <section aria-labelledby="choose-charge" className="max-w-3xl">
      <h2
        id="choose-charge"
        className="mb-4 font-display text-[1.375rem] font-medium tracking-[-0.015em] text-ink"
      >
        Which charge are you paying?
      </h2>
      <Card padding="p-0">
        <ul className="divide-y divide-border/80">
          {openCharges.map(charge => {
            const meta = paymentStatusMeta(charge);
            return (
              <li
                key={charge.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-ink">
                      {charge.description || chargeTypeLabel(charge.charge_type)}
                    </p>
                    <StatusBadge status={meta.status} label={meta.label} />
                  </div>
                  <p className="tabular mt-0.5 text-sm text-gray-ink">
                    Due {formatPaymentDate(charge.due_date)} · {formatPeso(charge.total_due)}
                  </p>
                </div>
                <Link
                  to="/boarder/payments/pay"
                  search={{ chargeId: charge.id }}
                  className={buttonClasses({ size: 'sm' })}
                >
                  Submit payment
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}

export function ChargeSummary({ detail }: { detail: PaymentCharge }) {
  const meta = paymentStatusMeta(detail);

  return (
    <Card padding="p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="kicker">You&apos;re paying</p>
          <h2 className="mt-0.5 font-display text-xl font-medium tracking-[-0.01em] text-ink">
            {detail.description || chargeTypeLabel(detail.charge_type)}
          </h2>
          <p className="mt-1 text-sm text-gray-ink">
            {detail.property_title ?? ''}
            {detail.room_title ? ` · ${detail.room_title}` : ''}
          </p>
        </div>
        <StatusBadge status={meta.status} label={meta.label} />
      </div>

      <p className="tabular mt-5 font-display text-[2.5rem] font-medium leading-none tracking-[-0.03em] text-ink">
        {formatPeso(detail.total_due)}
      </p>

      <dl className="tabular mt-5 flex flex-col divide-y divide-border/80 text-sm">
        <div className="flex justify-between py-2.5">
          <dt className="text-gray-ink">Amount</dt>
          <dd className="font-semibold text-ink">{formatPeso(detail.amount)}</dd>
        </div>
        {detail.late_fee > 0 ? (
          <div className="flex justify-between py-2.5">
            <dt className="text-gray-ink">Late fee</dt>
            <dd className="font-semibold text-warning-ink">{formatPeso(detail.late_fee)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between py-2.5">
          <dt className="text-gray-ink">Total</dt>
          <dd className="font-semibold text-ink">{formatPeso(detail.total_due)}</dd>
        </div>
        <div className="flex justify-between py-2.5">
          <dt className="text-gray-ink">Due</dt>
          <dd className="text-ink">{formatPaymentDate(detail.due_date)}</dd>
        </div>
      </dl>

      {detail.submissions.length > 0 ? (
        <div className="mt-5 border-t border-border pt-4">
          <h3 className="text-sm font-semibold text-ink">Submission history</h3>
          <ul className="mt-3 flex flex-col gap-3 text-sm">
            {detail.submissions.map(submission => (
              <li key={submission.id} className="flex items-start justify-between gap-3">
                <div className="min-w-0 text-gray-ink">
                  <p className="text-ink">
                    {formatPaymentDate(submission.created_at)} ·{' '}
                    {paymentMethodLabel(submission.payment_method)}
                  </p>
                  <p className="truncate text-xs">
                    {submissionRef(submission)}
                    {submission.rejection_reason ? ` · ${submission.rejection_reason}` : ''}
                  </p>
                </div>
                <StatusBadge
                  status={
                    submission.status === 'verified'
                      ? 'verified'
                      : submission.status === 'rejected'
                      ? 'rejected'
                      : 'awaiting_verification'
                  }
                  label={
                    submission.status === 'pending'
                      ? 'Awaiting'
                      : submission.status === 'verified'
                      ? 'Verified'
                      : submission.status
                  }
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
