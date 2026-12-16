import { Link } from '@tanstack/react-router';
import { DetailList } from './DetailList';
import { buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { formatPaymentDate, formatPeso } from '../../payments/payments';
import { BROWSE_LISTINGS_PATH } from '../../../shared/navigation/routes';

function joinAddress(data: Record<string, unknown>): string {
  return [data.address, data.city, data.province]
    .map(part => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(', ');
}

export function TenancyCard({
  isLoading,
  data,
}: {
  isLoading: boolean;
  data: Record<string, unknown> | null;
}) {
  if (isLoading) {
    return (
      <Card padding="p-6">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="mt-4 h-7 w-3/4" />
        <Skeleton className="mt-2 h-4 w-1/2" />
        <Skeleton className="mt-6 h-16 w-full" />
      </Card>
    );
  }

  if (!data) {
    return (
      <Card padding="p-6">
        <p className="kicker">Your room</p>
        <p className="mt-3 font-display text-xl font-medium text-ink">No active tenancy found</p>
        <p className="mt-1 text-sm text-gray-ink">
          Once your landlord starts your tenancy, your room details appear here.
        </p>
        <Link
          to={BROWSE_LISTINGS_PATH}
          className={buttonClasses({ variant: 'outline', className: 'mt-5' })}
        >
          Find a room
        </Link>
      </Card>
    );
  }

  const leaveStatus =
    typeof data.leave_request_status === 'string' ? data.leave_request_status : 'none';
  const address = joinAddress(data);
  const room = String(data.room_number ?? data.room_title ?? '—');

  return (
    <Card padding="p-6" className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="kicker">Your room</p>
        {leaveStatus === 'pending' ? (
          <StatusBadge status="pending" label="Leave requested" />
        ) : leaveStatus === 'approved' ? (
          <StatusBadge status="approved" label="Leave approved" />
        ) : (
          <StatusBadge status="active" label="Active tenancy" />
        )}
      </div>
      <h2 className="mt-3 font-display text-[1.5rem] font-medium leading-tight tracking-[-0.015em] text-ink">
        {String(data.property_name ?? 'Your tenancy')}
      </h2>
      {address ? (
        <p className="mt-1 flex items-start gap-1.5 text-sm text-gray-ink">
          <Icon name="location" size={16} className="mt-0.5 text-muted" />
          {address}
        </p>
      ) : null}

      <DetailList
        className="mt-5"
        items={[
          { label: 'Room', value: room },
          { label: 'Monthly rent', value: formatPeso(Number(data.monthly_rent ?? 0)) },
          {
            label: 'Moved in',
            value: data.tenancy_start_date
              ? formatPaymentDate(String(data.tenancy_start_date))
              : '—',
          },
          {
            label: leaveStatus === 'approved' ? 'Moving out' : 'Deposit',
            value:
              leaveStatus === 'approved'
                ? formatPaymentDate(String(data.intended_leave_date ?? ''))
                : formatPeso(Number(data.deposit ?? 0)),
          },
        ]}
      />

      <div className="mt-6 flex flex-wrap gap-2">
        <Link to="/boarder/tenancy" className={buttonClasses({ variant: 'outline', size: 'sm' })}>
          Tenancy details
        </Link>
        <Link to="/boarder/house-rules" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
          House rules
        </Link>
      </div>
    </Card>
  );
}
