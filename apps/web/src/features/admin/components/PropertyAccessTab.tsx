import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  getLandlordCreatedData,
  getProperties,
  getPropertyAccess,
  getPropertyAccessHistory,
  getVerifiedLandlords,
  removePropertyAccess,
  revokePropertyAccessInvitation,
  sendPropertyAccessInvitation,
} from '../admin.api';
import type {
  AdminPropertyAccessRow,
  AuthorizedLandlord,
  LandlordCreatedData,
  PropertyAccessHistoryEvent,
} from '@haven-space/contracts/admin';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Icon } from '../../../shared/ui/Icon';
import { TableSkeleton } from './AdminSkeletons';
import {
  fullName,
  formatWhen,
  InviteLandlordCard,
  PropertyAccessRowDetail,
} from './PropertyAccessParts';

export function PropertyAccessTab({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [selectedLandlord, setSelectedLandlord] = useState('');
  const [selectedProperty, setSelectedProperty] = useState('');
  const [removal, setRemoval] = useState<{
    property: AdminPropertyAccessRow;
    landlord: AuthorizedLandlord;
  } | null>(null);
  const [removalData, setRemovalData] = useState<LandlordCreatedData | null>(null);
  const [removalLoading, setRemovalLoading] = useState(false);
  /** Invitation awaiting confirmation before it is revoked. */
  const [revokeTarget, setRevokeTarget] = useState<{
    id: number;
    name: string;
    email: string;
  } | null>(null);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'property-access'] });
  };

  const access = useQuery({
    queryKey: ['admin', 'property-access'],
    queryFn: () => getPropertyAccess(token),
    enabled: Boolean(token),
  });

  const landlords = useQuery({
    queryKey: ['admin', 'landlords', 'verified'],
    queryFn: () => getVerifiedLandlords(token),
    enabled: Boolean(token),
  });

  const properties = useQuery({
    queryKey: ['admin', 'properties', 'all'],
    queryFn: () => getProperties(token),
    enabled: Boolean(token),
  });

  const history = useQuery({
    queryKey: ['admin', 'property-access', 'history'],
    queryFn: () => getPropertyAccessHistory(token),
    enabled: Boolean(token) && showHistory,
  });

  const sendInvite = useMutation({
    mutationFn: ({ landlordId, propertyId }: { landlordId: number; propertyId: number }) =>
      sendPropertyAccessInvitation(token, { landlordId, propertyId }),
    onSuccess: result => {
      setNotice(result.message);
      setError('');
      setSelectedLandlord('');
      setSelectedProperty('');
      invalidate();
    },
    onError: (inviteError: Error) => {
      setError(inviteError.message);
      setNotice('');
    },
  });

  const revokeInvite = useMutation({
    // Closing on settle keeps the dialog up — and its confirm button busy — until
    // the request actually finishes, rather than closing optimistically.
    onSettled: () => setRevokeTarget(null),
    mutationFn: (invitationId: number) => revokePropertyAccessInvitation(token, invitationId),
    onSuccess: result => {
      setNotice(result.message);
      setError('');
      invalidate();
    },
    onError: (revokeError: Error) => {
      setError(revokeError.message);
      setNotice('');
    },
  });

  const removeAccess = useMutation({
    mutationFn: ({ propertyId, landlordId }: { propertyId: number; landlordId: number }) =>
      removePropertyAccess(token, { propertyId, landlordId }),
    onSuccess: result => {
      setNotice(result.message);
      setError('');
      setRemoval(null);
      setRemovalData(null);
      invalidate();
    },
    onError: (removeError: Error) => {
      setError(removeError.message);
      setNotice('');
      setRemoval(null);
      setRemovalData(null);
    },
  });

  async function openRemoval(property: AdminPropertyAccessRow, landlord: AuthorizedLandlord) {
    setRemoval({ property, landlord });
    setRemovalData(null);
    setRemovalLoading(true);

    try {
      const response = await getLandlordCreatedData(token, property.id, landlord.id);
      setRemovalData(response.data.created);
    } catch {
      setRemovalData({ rooms: 0, tenants: 0, payments: 0, announcements: 0 });
    } finally {
      setRemovalLoading(false);
    }
  }

  function handleSubmitInvite(event: FormEvent) {
    event.preventDefault();
    const landlordId = Number.parseInt(selectedLandlord, 10);
    const propertyId = Number.parseInt(selectedProperty, 10);

    if (!Number.isFinite(landlordId) || !Number.isFinite(propertyId)) {
      setError('Select both a landlord and a property to invite.');
      return;
    }

    sendInvite.mutate({ landlordId, propertyId });
  }

  const columns: Column<AdminPropertyAccessRow>[] = [
    { header: 'Property', cell: row => row.title },
    { header: 'Owner', cell: row => row.owner.name },
    {
      header: 'Authorized landlords',
      cell: row => (row.authorized_landlords.length > 0 ? row.authorized_landlords.length : '—'),
    },
    {
      header: 'Pending invitations',
      cell: row => (row.pending_invitations.length > 0 ? row.pending_invitations.length : '—'),
    },
  ];

  const historyColumns: Column<PropertyAccessHistoryEvent>[] = [
    { header: 'Event', cell: row => row.type.replaceAll('_', ' ') },
    { header: 'Property', cell: row => row.property_name },
    { header: 'Landlord', cell: row => row.landlord_name },
    { header: 'Actor', cell: row => row.actor_name ?? '—' },
    { header: 'When', cell: row => formatWhen(row.at) },
  ];

  const createdLabel = (created: LandlordCreatedData): ReactNode => (
    <div className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
      <span>
        Rooms: <strong>{created.rooms}</strong>
      </span>
      <span>
        Tenants: <strong>{created.tenants}</strong>
      </span>
      <span>
        Payments: <strong>{created.payments}</strong>
      </span>
      <span>
        Announcements: <strong>{created.announcements}</strong>
      </span>
    </div>
  );

  return (
    <div className="space-y-6">
      {notice ? (
        <div className="rounded-xl border border-success-border bg-success-tint px-4 py-3 text-sm text-success-ink">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-xl border border-error-border bg-error-tint px-4 py-3 text-sm text-error-ink">
          {error}
        </div>
      ) : null}

      <InviteLandlordCard
        selectedLandlord={selectedLandlord}
        setSelectedLandlord={setSelectedLandlord}
        selectedProperty={selectedProperty}
        setSelectedProperty={setSelectedProperty}
        landlords={landlords}
        properties={properties}
        handleSubmitInvite={handleSubmitInvite}
        sendInvitePending={sendInvite.isPending}
      />

      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-ink">Properties &amp; access</h3>
        <Button
          type="button"
          variant="ghost"
          onClick={() => setShowHistory(value => !value)}
          className="flex items-center gap-2"
        >
          <Icon name="history" size={16} className="shrink-0" />
          {showHistory ? 'Hide history' : 'View history'}
        </Button>
      </div>

      {showHistory ? (
        <Card>
          {history.isLoading ? (
            <div aria-busy="true" aria-live="polite">
              <TableSkeleton rows={4} columns={3} />
            </div>
          ) : history.error ? (
            <ErrorState message={history.error.message} />
          ) : history.data && history.data.data.events.length > 0 ? (
            <DataTable<PropertyAccessHistoryEvent>
              rows={history.data.data.events}
              columns={historyColumns}
              keyFor={row => `${row.type}-${row.invitation_id ?? row.access_id}-${row.at}`}
            />
          ) : (
            <EmptyState title="No access history yet" />
          )}
        </Card>
      ) : null}

      {access.isLoading ? (
        <div aria-busy="true" aria-live="polite">
          <TableSkeleton rows={4} columns={3} />
        </div>
      ) : access.error ? (
        <ErrorState message={access.error.message} />
      ) : access.data && access.data.data.properties.length > 0 ? (
        <DataTable<AdminPropertyAccessRow>
          rows={access.data.data.properties}
          columns={columns}
          keyFor={row => row.id}
          expandable={row => (
            <PropertyAccessRowDetail
              row={row}
              openRemoval={openRemoval}
              revokePending={revokeInvite.isPending}
              setRevokeTarget={setRevokeTarget}
            />
          )}
        />
      ) : (
        <EmptyState title="No properties found" />
      )}

      {/* Revoking an invitation is irreversible for the invitee, so it confirms first (R26). */}
      <ConfirmDialog
        open={revokeTarget !== null}
        title={`Revoke invitation for ${revokeTarget?.name ?? ''}?`}
        message={`${
          revokeTarget?.email ?? ''
        } will no longer be able to accept access to this property.`}
        confirmLabel="Revoke invitation"
        busy={revokeInvite.isPending}
        onConfirm={() => {
          if (revokeTarget) revokeInvite.mutate(revokeTarget.id);
        }}
        onCancel={() => setRevokeTarget(null)}
      />

      <ConfirmDialog
        open={removal !== null}
        title="Remove access"
        message={
          removal ? (
            <div className="space-y-2">
              <p>
                Remove{' '}
                <strong>{fullName(removal.landlord.first_name, removal.landlord.last_name)}</strong>{' '}
                from <strong>{removal.property.title}</strong>?
              </p>
              {removalLoading ? (
                <p className="text-gray-ink">Checking data created by this landlord…</p>
              ) : removalData ? (
                <div className="rounded-md bg-cream p-3">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-ink">
                    Data they created
                  </p>
                  {createdLabel(removalData)}
                  <p className="mt-2 text-xs text-gray-ink">
                    Removing access does not delete this data. It stays with the property.
                  </p>
                </div>
              ) : null}
            </div>
          ) : null
        }
        confirmLabel="Remove access"
        busy={removalLoading || removeAccess.isPending}
        onConfirm={() => {
          if (removal) {
            removeAccess.mutate({
              propertyId: removal.property.id,
              landlordId: removal.landlord.id,
            });
          }
        }}
        onCancel={() => {
          setRemoval(null);
          setRemovalData(null);
        }}
      />
    </div>
  );
}
