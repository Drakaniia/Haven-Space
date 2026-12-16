import { useMemo, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  AssignAmenityModal,
  EditSubscriptionModal,
} from '../../../features/payments/components/AmenitySubscriptionModals';
import {
  CatalogItemModal,
  RejectRequestModal,
} from '../../../features/payments/components/LandlordAmenityModals';
import { LogUsageModal } from '../../../features/payments/components/LogUsageModal';
import { AMENITY_PRESETS } from '../../../features/payments/components/amenity-presets';
import {
  AmenityActivitySection,
  AmenityCatalogSection,
  AmenityPendingRequests,
} from '../../../features/payments/components/LandlordAmenitySections';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { SelectInput } from '../../../shared/ui/Field';
import { Icon } from '../../../shared/ui/Icon';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import { getProperties } from '../../../features/landlord/properties.api';
import {
  approveAmenityRequest,
  approveAmenityUsage,
  cancelLandlordAmenitySubscription,
  createLandlordAmenities,
  deleteLandlordAmenity,
  getLandlordAmenities,
  updateLandlordAmenity,
} from '../../../features/payments/amenities.api';
import { useAuth } from '../../../features/auth/auth-context';
import { PAYMENTS_ERROR_HINT, formatPeso } from '../../../features/payments/payments';
import type { PaidAmenity, TenancyAmenity } from '@haven-space/contracts/payments';

export const Route = createFileRoute('/landlord/payments/amenities')({
  component: LandlordAmenitiesPage,
});

function LandlordAmenitiesPage() {
  const { token } = useAuth();
  const { toasts, push, dismiss } = useToasts();
  const queryClient = useQueryClient();

  const [selectedPropertyId, setSelectedPropertyId] = useState<number | null>(null);
  const [tab, setTab] = useState<'subscriptions' | 'history'>('subscriptions');
  const [catalogModal, setCatalogModal] = useState<{ open: boolean; editing: PaidAmenity | null }>({
    open: false,
    editing: null,
  });
  const [assigning, setAssigning] = useState<PaidAmenity | null>(null);
  const [logging, setLogging] = useState<PaidAmenity | null>(null);
  const [deleting, setDeleting] = useState<PaidAmenity | null>(null);
  const [editingSub, setEditingSub] = useState<TenancyAmenity | null>(null);
  const [rejecting, setRejecting] = useState<{
    kind: 'subscription' | 'usage';
    id: number;
    label: string;
  } | null>(null);

  const propertiesQuery = useQuery({
    queryKey: ['landlord-properties'],
    queryFn: () => getProperties(token!),
    enabled: Boolean(token),
  });

  const propertyList = propertiesQuery.data?.data.properties ?? [];
  const activePropertyId = selectedPropertyId ?? propertyList[0]?.id ?? null;

  const amenitiesQuery = useQuery({
    queryKey: ['landlord-amenities', activePropertyId],
    queryFn: () => getLandlordAmenities(token!, activePropertyId!),
    enabled: Boolean(token) && activePropertyId !== null,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['landlord-amenities'] });
    void queryClient.invalidateQueries({ queryKey: ['payment-tracker'] });
  };

  const addStarterPresets = useMutation({
    mutationFn: () =>
      createLandlordAmenities(token!, activePropertyId!, AMENITY_PRESETS.slice(0, 5)),
    onSuccess: () => {
      push({ tone: 'success', message: 'Starter amenities added' });
      refresh();
    },
    onError: err => push({ tone: 'error', message: err.message }),
  });

  const toggleActive = useMutation({
    mutationFn: (item: PaidAmenity) =>
      updateLandlordAmenity(token!, item.id, { is_active: !item.is_active }),
    onSuccess: (_, item) => {
      push({
        tone: 'success',
        message: item.is_active ? `${item.name} archived` : `${item.name} reactivated`,
      });
      refresh();
    },
    onError: err => push({ tone: 'error', message: err.message }),
  });

  const deleteAmenity = useMutation({
    mutationFn: (item: PaidAmenity) => deleteLandlordAmenity(token!, item.id),
    onSuccess: (_, item) => {
      push({ tone: 'success', message: `${item.name} deleted` });
      setDeleting(null);
      refresh();
    },
    onError: err => {
      push({ tone: 'error', message: err.message });
      setDeleting(null);
    },
  });

  const approveSub = useMutation({
    mutationFn: (id: number) => approveAmenityRequest(token!, id),
    onSuccess: () => {
      push({ tone: 'success', message: 'Amenity approved and billed' });
      refresh();
    },
    onError: err => push({ tone: 'error', message: err.message }),
  });

  const approveUsage = useMutation({
    mutationFn: (id: number) => approveAmenityUsage(token!, id),
    onSuccess: () => {
      push({ tone: 'success', message: 'Usage confirmed and billed' });
      refresh();
    },
    onError: err => push({ tone: 'error', message: err.message }),
  });

  const cancelSub = useMutation({
    mutationFn: (id: number) => cancelLandlordAmenitySubscription(token!, id),
    onSuccess: () => {
      push({ tone: 'success', message: 'Subscription ended' });
      refresh();
    },
    onError: err => push({ tone: 'error', message: err.message }),
  });

  const data = amenitiesQuery.data?.data;
  const pendingCount = useMemo(
    () =>
      (data?.pending_requests.subscriptions.length ?? 0) +
      (data?.pending_requests.usage.length ?? 0),
    [data]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        icon="sparkles"
        title="Amenities"
        subtitle="Manage billable add-ons, slot limits, usage charges, and recurring amenity renewals."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {propertyList.length > 0 ? (
              <SelectInput
                aria-label="Property"
                value={activePropertyId ? String(activePropertyId) : ''}
                onChange={e => setSelectedPropertyId(Number(e.target.value))}
                className="!w-auto min-w-[200px]"
              >
                {propertyList.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SelectInput>
            ) : null}
            <Button
              disabled={!activePropertyId}
              onClick={() => setCatalogModal({ open: true, editing: null })}
            >
              <Icon name="plus" size={16} />
              Add amenity
            </Button>
          </div>
        }
      />

      {propertiesQuery.isLoading || amenitiesQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map(i => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : null}

      {amenitiesQuery.isError ? (
        <ErrorState
          message={amenitiesQuery.error.message}
          hint={PAYMENTS_ERROR_HINT}
          action={<Button onClick={() => amenitiesQuery.refetch()}>Retry</Button>}
        />
      ) : null}

      {!propertiesQuery.isLoading && propertyList.length === 0 ? (
        <EmptyState
          icon="buildingOffice"
          title="No properties yet"
          description="Create a property listing first before configuring billable amenities."
        />
      ) : null}

      {data ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <p className="kicker">Active catalog</p>
              <p className="mt-2 font-display text-2xl font-medium text-ink">
                {data.summary.active_catalog_count}
              </p>
              <p className="mt-1 text-xs text-gray-ink">Items in {data.property.title}</p>
            </Card>
            <Card>
              <p className="kicker">Monthly recurring</p>
              <p className="tabular mt-2 font-display text-2xl font-medium text-ink">
                {formatPeso(data.summary.monthly_recurring_revenue)}
              </p>
              <p className="mt-1 text-xs text-gray-ink">From active monthly add-ons</p>
            </Card>
            <Card>
              <p className="kicker">Pending requests</p>
              <p className="mt-2 font-display text-2xl font-medium text-ink">{pendingCount}</p>
              <p className="mt-1 text-xs text-gray-ink">Waiting on your approval</p>
            </Card>
            <Card>
              <p className="kicker">Collected this month</p>
              <p className="tabular mt-2 font-display text-2xl font-medium text-ink">
                {formatPeso(data.summary.month_collected)}
              </p>
              <p className="mt-1 text-xs text-gray-ink">
                of {formatPeso(data.summary.month_billed)} billed
              </p>
            </Card>
          </div>

          {pendingCount > 0 ? (
            <AmenityPendingRequests
              data={data}
              pendingCount={pendingCount}
              approveSub={approveSub}
              approveUsage={approveUsage}
              setRejecting={setRejecting}
            />
          ) : null}

          <AmenityCatalogSection
            data={data}
            addStarterPresets={addStarterPresets}
            toggleActive={toggleActive}
            setCatalogModal={setCatalogModal}
            setAssigning={setAssigning}
            setLogging={setLogging}
            setDeleting={setDeleting}
          />

          <AmenityActivitySection
            data={data}
            tab={tab}
            setTab={setTab}
            setEditingSub={setEditingSub}
            cancelSub={cancelSub}
          />
        </>
      ) : null}

      <CatalogItemModal
        open={catalogModal.open}
        editing={catalogModal.editing}
        propertyId={activePropertyId}
        token={token ?? ''}
        onClose={() => setCatalogModal({ open: false, editing: null })}
        onSaved={msg => {
          push({ tone: 'success', message: msg });
          refresh();
        }}
        onError={msg => push({ tone: 'error', message: msg })}
      />

      <AssignAmenityModal
        amenity={assigning}
        propertyId={activePropertyId}
        boarders={data?.boarders ?? []}
        token={token ?? ''}
        onClose={() => setAssigning(null)}
        onDone={msg => {
          push({ tone: 'success', message: msg });
          refresh();
        }}
        onError={msg => push({ tone: 'error', message: msg })}
      />

      <LogUsageModal
        amenity={logging}
        propertyId={activePropertyId}
        boarders={data?.boarders ?? []}
        token={token ?? ''}
        onClose={() => setLogging(null)}
        onDone={msg => {
          push({ tone: 'success', message: msg });
          refresh();
        }}
        onError={msg => push({ tone: 'error', message: msg })}
      />

      <EditSubscriptionModal
        subscription={editingSub}
        token={token ?? ''}
        onClose={() => setEditingSub(null)}
        onDone={msg => {
          push({ tone: 'success', message: msg });
          refresh();
        }}
        onError={msg => push({ tone: 'error', message: msg })}
      />

      <RejectRequestModal
        target={rejecting}
        token={token ?? ''}
        onClose={() => setRejecting(null)}
        onDone={msg => {
          push({ tone: 'success', message: msg });
          refresh();
        }}
        onError={msg => push({ tone: 'error', message: msg })}
      />

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete ${deleting?.name ?? 'amenity'}?`}
        message="This removes it from the catalog for good. Amenities with subscriptions, usage or charges cannot be deleted. Archive those instead."
        confirmLabel="Delete"
        busy={deleteAmenity.isPending}
        onConfirm={() => deleting && deleteAmenity.mutate(deleting)}
        onCancel={() => setDeleting(null)}
      />

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
