import { useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { BillDetailPanel } from '../../../features/payments/components/utility-bills/BillDetailPanel';
import { BillForm } from '../../../features/payments/components/utility-bills/BillForm';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Drawer } from '../../../shared/ui/Drawer';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Field, SelectInput } from '../../../shared/ui/Field';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import { getProperties } from '../../../features/landlord/properties.api';
import { getLandlordBill, listLandlordBills, peso, type BillDetail } from '../../../features/payments/utility-bills.api';
import { useAuth } from '../../../features/auth/auth-context';
import { PAYMENTS_ERROR_HINT, formatPaymentDate } from '../../../features/payments/payments';

// The shell (Protected + RoleShell) lives in `landlord/payments.tsx`.
export const Route = createFileRoute('/landlord/payments/bills')({
  component: LandlordBillsPage,
});

type Panel = { kind: 'create' } | { kind: 'view'; billId: number } | { kind: 'edit'; detail: BillDetail } | null;

/**
 * Utility bills (issue #100): split electricity, water, internet and similar costs
 * across a property's tenants. Each included tenant's share is a regular payments
 * charge, so paying, proof upload and verification reuse the existing flows.
 */
function LandlordBillsPage() {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const { toasts, push, dismiss } = useToasts();
  const [propertyId, setPropertyId] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel>(null);

  const properties = useQuery({
    queryKey: ['landlord-properties'],
    queryFn: () => getProperties(token!),
    enabled: Boolean(token),
  });
  const propertyList = properties.data?.data.properties ?? [];
  const activeProperty = propertyId ?? propertyList[0]?.id ?? null;

  const bills = useQuery({
    queryKey: ['landlord-utility-bills', activeProperty],
    queryFn: () => listLandlordBills(token!, activeProperty),
    enabled: Boolean(token && activeProperty),
  });
  const viewing = panel?.kind === 'view' ? panel.billId : null;
  const detail = useQuery({
    queryKey: ['landlord-utility-bill', viewing],
    queryFn: () => getLandlordBill(token!, viewing!),
    enabled: Boolean(token && viewing),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['landlord-utility-bills'] });
    void queryClient.invalidateQueries({ queryKey: ['landlord-utility-bill'] });
  };
  const onError = (message: string) => push({ tone: 'error', message });
  const rows = bills.data?.data.bills ?? [];

  return (
    <div className="space-y-6">
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      <PageHeader
        title="Utility bills"
        subtitle="Split shared costs like electricity, water and internet across your tenants."
        actions={
          activeProperty ? <Button onClick={() => setPanel({ kind: 'create' })}>New bill</Button> : null
        }
      />

      {propertyList.length > 1 ? (
        <Field label="Property" htmlFor="bills-property">
          <SelectInput
            id="bills-property"
            value={activeProperty ?? ''}
            onChange={e => setPropertyId(Number(e.target.value))}
          >
            {propertyList.map(property => (
              <option key={property.id} value={property.id}>
                {property.name}
              </option>
            ))}
          </SelectInput>
        </Field>
      ) : null}

      {properties.isLoading || bills.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : bills.isError || properties.isError ? (
        <ErrorState
          message="Could not load bills"
          hint={PAYMENTS_ERROR_HINT}
          action={<Button onClick={() => void bills.refetch()}>Retry</Button>}
        />
      ) : !activeProperty ? (
        <EmptyState title="No properties yet" description="Add a property before creating utility bills." />
      ) : rows.length === 0 ? (
        <EmptyState title="No utility bills" description="Create a bill to split a shared cost across tenants." />
      ) : (
        <Card className="divide-y divide-border/80 p-0">
          {rows.map(bill => (
            <button
              key={bill.id}
              type="button"
              onClick={() => setPanel({ kind: 'view', billId: bill.id })}
              className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none"
            >
              <div>
                <p className="font-medium text-ink">{bill.title}</p>
                <p className="text-xs capitalize text-gray-ink">
                  {bill.category} · due {formatPaymentDate(bill.due_date)} · {bill.summary.paid_count}/
                  {bill.summary.included_count} paid
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm text-gray-ink">
                  {peso(bill.summary.collected)} / {peso(bill.summary.total)}
                </span>
                <StatusBadge status={bill.status} />
              </div>
            </button>
          ))}
        </Card>
      )}

      <Drawer
        open={panel !== null}
        width="lg"
        title={
          panel?.kind === 'create'
            ? 'New utility bill'
            : panel?.kind === 'edit'
              ? `Edit ${panel.detail.bill.title}`
              : (detail.data?.data.bill.title ?? 'Bill')
        }
        onClose={() => setPanel(null)}
      >
        {panel?.kind === 'create' && activeProperty ? (
          <BillForm
            token={token!}
            propertyId={activeProperty}
            onCancel={() => setPanel(null)}
            onSaved={saved => {
              refresh();
              push({ tone: 'success', message: 'Draft saved' });
              setPanel({ kind: 'view', billId: saved.bill.id });
            }}
          />
        ) : null}
        {panel?.kind === 'edit' ? (
          <BillForm
            token={token!}
            propertyId={panel.detail.bill.property_id}
            initial={panel.detail}
            onCancel={() => setPanel({ kind: 'view', billId: panel.detail.bill.id })}
            onSaved={saved => {
              refresh();
              push({ tone: 'success', message: 'Bill updated' });
              setPanel({ kind: 'view', billId: saved.bill.id });
            }}
          />
        ) : null}
        {panel?.kind === 'view' ? (
          detail.isLoading ? (
            <Skeleton className="h-60 w-full" />
          ) : detail.data ? (
            <BillDetailPanel
              token={token!}
              detail={detail.data.data}
              onError={onError}
              onEdit={() => setPanel({ kind: 'edit', detail: detail.data!.data })}
              onDeleted={() => {
                refresh();
                push({ tone: 'success', message: 'Draft deleted' });
                setPanel(null);
              }}
              onChanged={(_fresh, message) => {
                refresh();
                push({ tone: 'success', message });
              }}
            />
          ) : (
            <ErrorState
              message="Could not load this bill"
              action={<Button onClick={() => void detail.refetch()}>Retry</Button>}
            />
          )
        ) : null}
      </Drawer>
    </div>
  );
}
