import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { DetailList, type DetailItem } from '../../boarder/components/DetailList';
import { buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { formatPaymentDate } from '../../payments/payments';

function joinAddress(data: Record<string, unknown>): string {
  return [data.address, data.city, data.province]
    .map(part => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(', ');
}

function dateOrDash(value: unknown): string {
  return typeof value === 'string' && value ? formatPaymentDate(value) : '—';
}

/**
 * The tenancy page frame shared by every state: the property as the page title,
 * the lease summary on the left, and the state-specific "your stay" panel on
 * the right (stacked below on small screens).
 */
export function TenancyLayout({
  data,
  badge,
  extraDetails,
  children,
}: {
  data: Record<string, unknown>;
  badge: ReactNode;
  extraDetails: DetailItem[];
  children: ReactNode;
}) {
  const address = joinAddress(data);

  return (
    <div>
      <header className="rise-in mb-8">
        <p className="kicker">My tenancy</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="font-display text-[1.875rem] font-medium leading-[1.1] tracking-[-0.02em] text-ink sm:text-[2.125rem]">
            {String(data.property_name ?? 'Your tenancy')}
          </h1>
          {badge}
        </div>
        {address ? (
          <p className="mt-2 flex items-start gap-1.5 text-[0.9375rem] text-gray-ink">
            <Icon name="location" size={16} className="mt-1 text-muted" />
            {address}
          </p>
        ) : null}
      </header>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card padding="p-6">
          <h2 className="font-display text-xl font-medium tracking-[-0.01em] text-ink">
            Lease summary
          </h2>
          <TenancyDetails data={data} extra={extraDetails} />
          <div className="mt-6 flex flex-wrap gap-2 border-t border-border/80 pt-5">
            <Link
              to="/boarder/payments"
              className={buttonClasses({ variant: 'outline', size: 'sm' })}
            >
              Payments
            </Link>
            <Link
              to="/boarder/house-rules"
              className={buttonClasses({ variant: 'ghost', size: 'sm' })}
            >
              House rules
            </Link>
            <Link
              to="/boarder/messages"
              className={buttonClasses({ variant: 'ghost', size: 'sm' })}
            >
              Messages
            </Link>
          </div>
        </Card>

        <Card padding="p-6">{children}</Card>
      </div>
    </div>
  );
}

function TenancyDetails({
  data,
  extra = [],
}: {
  data: Record<string, unknown>;
  extra?: DetailItem[];
}) {
  return (
    <DetailList
      className="mt-4"
      items={[
        { label: 'Room', value: String(data.room_number ?? data.room_title ?? '—') },
        {
          label: 'Monthly rent',
          value: `₱${Number(data.monthly_rent ?? 0).toLocaleString()}`,
        },
        { label: 'Move-in date', value: dateOrDash(data.tenancy_start_date) },
        { label: 'Deposit', value: `₱${Number(data.deposit ?? 0).toLocaleString()}` },
        ...extra,
      ]}
    />
  );
}
