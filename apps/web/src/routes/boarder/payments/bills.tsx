import { useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';

import { Button, buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Modal } from '../../../shared/ui/Modal';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { ApiRequestError } from '../../../shared/api/http';
import {
  SHARE_STATUS_LABEL,
  listBoarderBills,
  peso,
  type BoarderBill,
} from '../../../features/payments/utility-bills.api';
import { useAuth } from '../../../features/auth/auth-context';
import { PAYMENTS_ERROR_HINT, formatPaymentDate } from '../../../features/payments/payments';

// The shell (Protected + RoleShell) lives in `boarder/payments.tsx`.
export const Route = createFileRoute('/boarder/payments/bills')({
  component: BoarderBillsPage,
});

/**
 * My Bills (issue #100): utility shares the landlord billed to this boarder. Only
 * bills that include the boarder come back from the API, so excluded tenants never
 * see them. Paying reuses the existing pay page (`?chargeId=`), so cash claims,
 * online proof upload and landlord verification are the same as rent.
 */
function BoarderBillsPage() {
  const { token } = useAuth();
  const [viewing, setViewing] = useState<BoarderBill | null>(null);

  const query = useQuery({
    queryKey: ['boarder-utility-bills'],
    queryFn: () => listBoarderBills(token!),
    enabled: Boolean(token),
  });
  const bills = query.data?.data.bills ?? [];
  const outstanding = bills.reduce((sum, bill) => sum + (bill.share?.outstanding ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        icon="banknotes"
        title="My Bills"
        subtitle={
          query.data
            ? `${peso(outstanding)} outstanding across ${bills.length} bill${
                bills.length === 1 ? '' : 's'
              }`
            : 'Utility and shared-expense bills your landlord assigned to you.'
        }
        actions={
          <Link to="/boarder/payments" className={buttonClasses({ variant: 'outline' })}>
            View full ledger
          </Link>
        }
      />

      {query.isLoading ? <Skeleton className="h-40 rounded-2xl" /> : null}

      {query.isError ? (
        query.error instanceof ApiRequestError && query.error.status === 403 ? (
          <EmptyState
            icon="banknotes"
            title="No bills yet"
            description="Bills appear here once your booking is confirmed."
          />
        ) : (
          <ErrorState
            message={query.error.message}
            hint={PAYMENTS_ERROR_HINT}
            action={<Button onClick={() => query.refetch()}>Retry</Button>}
          />
        )
      ) : null}

      {query.data && bills.length === 0 ? (
        <EmptyState
          icon="banknotes"
          title="No bills"
          description="You have no utility bills right now."
        />
      ) : null}

      {bills.length > 0 ? (
        <Card>
          <div className="divide-y divide-border/80">
            {bills.map(bill => (
              <div key={bill.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium text-ink">{bill.title}</p>
                  <p className="text-xs text-gray-ink">
                    <span className="capitalize">{bill.category}</span> ·{' '}
                    {formatPaymentDate(bill.period_start)} – {formatPaymentDate(bill.period_end)} ·
                    Due {formatPaymentDate(bill.due_date)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-ink">{peso(bill.share?.amount ?? 0)}</span>
                  {bill.status === 'cancelled' ? (
                    <StatusBadge status="cancelled" />
                  ) : bill.share ? (
                    <StatusBadge
                      status={bill.share.status}
                      label={SHARE_STATUS_LABEL[bill.share.status]}
                    />
                  ) : null}
                  <Button size="sm" variant="ghost" onClick={() => setViewing(bill)}>
                    Details
                  </Button>
                  {bill.status === 'published' && bill.share?.open_charge_id ? (
                    <Link
                      to="/boarder/payments/pay"
                      search={{ chargeId: bill.share.open_charge_id }}
                      className={buttonClasses({ size: 'sm' })}
                    >
                      Pay
                    </Link>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Modal
        open={Boolean(viewing)}
        title={viewing?.title ?? 'Bill'}
        onClose={() => setViewing(null)}
      >
        {viewing ? <BillDetails bill={viewing} /> : null}
      </Modal>
    </div>
  );
}

function BillDetails({ bill }: { bill: BoarderBill }) {
  const share = bill.share;
  const rows: Array<[string, string]> = [
    ['Property', bill.property_title ?? ''],
    ['Category', bill.category],
    [
      'Billing period',
      `${formatPaymentDate(bill.period_start)} – ${formatPaymentDate(bill.period_end)}`,
    ],
    ['Due date', formatPaymentDate(bill.due_date)],
    ['Bill total', peso(bill.total)],
    [
      'Split',
      bill.allocation_method === 'equal'
        ? `Equal among ${bill.included_count} tenants`
        : 'Set per tenant',
    ],
    ['Your share', peso(share?.amount ?? 0)],
    ['Paid', peso(share?.paid ?? 0)],
    ['Outstanding', peso(share?.outstanding ?? 0)],
  ];
  if (share && share.refund_due > 0) rows.push(['Refund owed to you', peso(share.refund_due)]);
  if (bill.status === 'cancelled') rows.push(['Cancelled', bill.cancel_reason ?? '']);

  return (
    <div className="space-y-4 text-sm">
      {bill.description ? <p className="text-gray-ink">{bill.description}</p> : null}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-gray-ink">{label}</dt>
            <dd className="font-medium capitalize text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {bill.image_url ? (
        <a href={bill.image_url} target="_blank" rel="noreferrer">
          <img
            src={bill.image_url}
            alt={`Original ${bill.title} bill`}
            className="max-h-64 rounded-xl border border-border"
          />
        </a>
      ) : null}
      {share && share.charges.length > 0 ? (
        <div>
          <p className="mb-1 font-medium text-ink">Payment history</p>
          <ul className="space-y-1 text-gray-ink">
            {share.charges.map(charge => (
              <li key={charge.id} className="flex justify-between gap-3">
                <span>
                  {peso(charge.amount)} · due {formatPaymentDate(charge.due_date)}
                </span>
                <StatusBadge status={charge.status} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
