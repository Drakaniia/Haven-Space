import { Link } from '@tanstack/react-router';
import { DetailList, type DetailItem } from '../../boarder/components/DetailList';
import { Button } from '../../../shared/ui/Button';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { formatPaymentDate, manilaToday } from '../../payments/payments';
import { TenancyLayout } from './TenancyLayout';

/** Approved departure: read-only until the date, with an optional early exit (spec `leave-now` §5.1). */
export function ApprovedLeaveState({
  data,
  onLeaveNow,
}: {
  data: Record<string, unknown>;
  onLeaveNow: () => void;
}) {
  const propertyName = String(data.property_name ?? 'Your tenancy');
  const leaveDate =
    typeof data.intended_leave_date === 'string' && data.intended_leave_date
      ? formatPaymentDate(data.intended_leave_date)
      : '—';
  const canLeaveNow =
    typeof data.intended_leave_date === 'string' && data.intended_leave_date > manilaToday();
  const balance = Number(data.outstanding_balance ?? 0);
  const hasBalance = Number.isFinite(balance) && balance > 0;

  return (
    <TenancyLayout
      data={data}
      badge={<StatusBadge status="approved" label="Leave approved" />}
      extraDetails={[{ label: 'Moving out', value: leaveDate }]}
    >
      <p className="kicker">Your stay</p>
      <h2 className="mt-0.5 font-display text-xl font-medium tracking-[-0.01em] text-ink">
        Leave approved
      </h2>
      <p className="mt-1 text-sm text-gray-ink">You&apos;re moving out on {leaveDate}.</p>
      <p className="mt-2 text-sm leading-relaxed text-gray-ink">
        Your tenancy at {propertyName} ends on {leaveDate}.
        {canLeaveNow
          ? ' If you need to move out sooner, you can leave now. Your landlord will be notified and your tenancy ends today.'
          : ''}
      </p>
      {canLeaveNow ? (
        <div className="mt-5 border-t border-border/80 pt-5">
          {hasBalance ? (
            <p className="mb-4 rounded-xl border border-warning-border bg-warning-tint px-3 py-2 text-sm text-warning-ink">
              You have an outstanding balance of ₱{balance.toLocaleString('en-PH')}. Settle your
              fees before you can leave now. Payments awaiting your landlord&apos;s verification
              also count.{' '}
              <Link to="/boarder/payments" className="font-semibold underline">
                Go to Payments
              </Link>
            </p>
          ) : null}
          <Button variant="danger" disabled={hasBalance} onClick={onLeaveNow}>
            Leave now
          </Button>
        </div>
      ) : null}
    </TenancyLayout>
  );
}

export function PendingLeaveState({ data }: { data: Record<string, unknown> }) {
  const reason =
    typeof data.leave_request_reason === 'string' && data.leave_request_reason
      ? data.leave_request_reason
      : null;
  const intendedDate =
    typeof data.intended_leave_date === 'string' && data.intended_leave_date
      ? data.intended_leave_date
      : null;
  const submittedDate =
    typeof data.leave_request_date === 'string' && data.leave_request_date
      ? data.leave_request_date
      : null;

  const requestDetails: DetailItem[] = [
    ...(reason ? [{ label: 'Reason', value: reason }] : []),
    ...(intendedDate
      ? [{ label: 'Intended leave date', value: formatPaymentDate(intendedDate) }]
      : []),
    ...(submittedDate ? [{ label: 'Requested on', value: formatPaymentDate(submittedDate) }] : []),
  ];

  return (
    <TenancyLayout
      data={data}
      badge={<StatusBadge status="pending" label="Leave requested" />}
      extraDetails={[]}
    >
      <p className="kicker">Your stay</p>
      <h2 className="mt-0.5 font-display text-xl font-medium tracking-[-0.01em] text-ink">
        Leave request pending
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-gray-ink">
        Your landlord will review your request. Your room stays reserved for you until it&apos;s
        approved, and you can&apos;t submit another request until it&apos;s resolved.
      </p>
      {requestDetails.length > 0 ? (
        <DetailList className="mt-5" columns={2} items={requestDetails} />
      ) : null}
    </TenancyLayout>
  );
}
