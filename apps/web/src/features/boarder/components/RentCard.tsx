import { Link } from '@tanstack/react-router';
import type { UseQueryResult } from '@tanstack/react-query';
import { Button, buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import {
  chargeTypeLabel,
  formatPaymentDate,
  formatPeso,
  isChargeOpen,
  latestSubmission,
  paymentStatusMeta,
} from '../../payments/payments';
import type { BoarderPaymentsResponse, PaymentCharge } from '@haven-space/contracts/payments';

/**
 * The charge the boarder should act on next: the earliest open charge that is
 * still waiting on them, falling back to one that is waiting on the landlord.
 */
function nextActionableCharge(charges: PaymentCharge[]): PaymentCharge | null {
  const open = charges
    .filter(isChargeOpen)
    .sort((left, right) => (left.due_date < right.due_date ? -1 : 1));
  const waitingOnBoarder = open.find(charge => latestSubmission(charge)?.status !== 'pending');

  return waitingOnBoarder ?? open[0] ?? null;
}

export function RentCard({ ledger }: { ledger: UseQueryResult<BoarderPaymentsResponse> }) {
  if (ledger.isLoading) {
    return (
      <Card padding="p-6">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="mt-4 h-11 w-48" />
        <Skeleton className="mt-3 h-4 w-56" />
        <Skeleton className="mt-6 h-10 w-32 rounded-xl" />
      </Card>
    );
  }

  if (ledger.isError) {
    return (
      <Card padding="p-6">
        <p className="kicker">Rent</p>
        <p className="mt-3 font-semibold text-ink">We couldn&apos;t load your payments.</p>
        <p className="mt-1 text-sm text-gray-ink">Your balance will show here once it loads.</p>
        <div className="mt-5">
          <Button variant="outline" size="sm" onClick={() => void ledger.refetch()}>
            Try again
          </Button>
        </div>
      </Card>
    );
  }

  const charges = ledger.data?.data.charges ?? [];
  const summary = ledger.data?.data.summary;
  const next = nextActionableCharge(charges);
  const openCount = charges.filter(isChargeOpen).length;

  if (!next) {
    return (
      <Card padding="p-6" className="flex flex-col">
        <p className="kicker">Rent</p>
        <div className="mt-4 flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success-tint text-success-ink">
            <Icon name="check" size={20} />
          </span>
          <div>
            <p className="font-display text-2xl font-medium tracking-[-0.015em] text-ink">
              You&apos;re all paid up
            </p>
            <p className="mt-1 text-sm text-gray-ink">
              {charges.length === 0
                ? 'Your rent and other charges will appear here once your landlord adds them.'
                : 'Nothing is waiting on you right now. New charges appear here when they are due.'}
            </p>
          </div>
        </div>
        <div className="mt-6">
          <Link to="/boarder/payments" className={buttonClasses({ variant: 'outline' })}>
            View payment history
          </Link>
        </div>
      </Card>
    );
  }

  const meta = paymentStatusMeta(next);
  const pendingReview = latestSubmission(next)?.status === 'pending';
  const label = next.description || chargeTypeLabel(next.charge_type);

  return (
    <Card padding="p-6" className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="kicker">{pendingReview ? 'Waiting on your landlord' : 'Next payment'}</p>
        <StatusBadge status={meta.status} label={meta.label} />
      </div>

      <p className="tabular mt-4 font-display text-[2.75rem] font-medium leading-none tracking-[-0.03em] text-ink sm:text-[3.25rem]">
        {formatPeso(next.total_due)}
      </p>
      <p className="mt-3 text-[0.9375rem] text-gray-ink">
        <span className="font-semibold text-ink">{label}</span> · due{' '}
        {formatPaymentDate(next.due_date)}
      </p>
      {next.late_fee > 0 ? (
        <p className="mt-1 text-sm text-warning-ink">
          Includes a {formatPeso(next.late_fee)} late fee.
        </p>
      ) : null}
      {pendingReview ? (
        <p className="mt-1 text-sm text-gray-ink">
          You sent proof on {formatPaymentDate(latestSubmission(next)?.created_at)}. We&apos;ll let
          you know once it&apos;s verified.
        </p>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Link
          to="/boarder/payments/pay"
          search={{ chargeId: next.id }}
          className={buttonClasses({ variant: pendingReview ? 'outline' : 'primary', size: 'lg' })}
        >
          {pendingReview ? 'View submission' : 'Pay now'}
        </Link>
        <Link to="/boarder/payments" className={buttonClasses({ variant: 'ghost' })}>
          All payments
        </Link>
      </div>

      {openCount > 1 && summary ? (
        <p className="mt-6 border-t border-border/80 pt-4 text-sm text-gray-ink">
          {openCount} open charges · {formatPeso(summary.total_due)} balance in total
          {summary.overdue_count > 0 ? `, ${summary.overdue_count} overdue` : ''}.
        </p>
      ) : null}
    </Card>
  );
}
