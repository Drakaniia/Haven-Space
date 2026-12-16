import type { UseQueryResult } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Field, SelectInput } from '../../../shared/ui/Field';
import { Icon } from '../../../shared/ui/Icon';
import type {
  AdminLandlordsResponse,
  AdminPropertiesResponse,
  AdminPropertyAccessRow,
  AuthorizedLandlord,
} from '@haven-space/contracts/admin';

export function formatWhen(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function fullName(first: string, last: string): string {
  return [first, last].filter(Boolean).join(' ').trim() || '—';
}

export function InviteLandlordCard({
  selectedLandlord,
  setSelectedLandlord,
  selectedProperty,
  setSelectedProperty,
  landlords,
  properties,
  handleSubmitInvite,
  sendInvitePending,
}: {
  selectedLandlord: string;
  setSelectedLandlord: (value: string) => void;
  selectedProperty: string;
  setSelectedProperty: (value: string) => void;
  landlords: UseQueryResult<AdminLandlordsResponse>;
  properties: UseQueryResult<AdminPropertiesResponse>;
  handleSubmitInvite: (event: FormEvent) => void;
  sendInvitePending: boolean;
}) {
  return (
    <Card>
      <div className="mb-4 flex items-center gap-3">
        <Icon name="users" size={24} className="shrink-0" />
        <div>
          <h3 className="font-semibold text-ink">Invite a landlord</h3>
          <p className="text-sm text-gray-ink">
            Grant another landlord access to one of your platform's properties.
          </p>
        </div>
      </div>
      <form className="flex flex-col gap-4" onSubmit={handleSubmitInvite}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="Landlord (verified accounts)" htmlFor="access-landlord">
            <SelectInput
              id="access-landlord"
              value={selectedLandlord}
              onChange={event => setSelectedLandlord(event.target.value)}
              disabled={landlords.isLoading}
            >
              <option value="">Select a landlord…</option>
              {(landlords.data?.data ?? []).map(landlord => (
                <option key={landlord.id} value={landlord.id}>
                  {fullName(landlord.first_name, landlord.last_name)} — {landlord.email}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="Property" htmlFor="access-property">
            <SelectInput
              id="access-property"
              value={selectedProperty}
              onChange={event => setSelectedProperty(event.target.value)}
              disabled={properties.isLoading}
            >
              <option value="">Select a property…</option>
              {(properties.data?.data ?? []).map(property => (
                <option key={property.id} value={property.id}>
                  {property.title} — {fullName(property.landlord_first, property.landlord_last)}
                </option>
              ))}
            </SelectInput>
          </Field>
        </div>
        <div>
          <Button type="submit" disabled={sendInvitePending}>
            {sendInvitePending ? 'Sending…' : 'Send invitation'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function PropertyAccessRowDetail({
  row,
  openRemoval,
  revokePending,
  setRevokeTarget,
}: {
  row: AdminPropertyAccessRow;
  openRemoval: (property: AdminPropertyAccessRow, landlord: AuthorizedLandlord) => void;
  revokePending: boolean;
  setRevokeTarget: (target: { id: number; name: string; email: string }) => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-sm font-semibold text-ink">Authorized landlords</p>
        {row.authorized_landlords.length > 0 ? (
          <ul className="divide-y divide-border">
            {row.authorized_landlords.map(landlord => (
              <li
                key={landlord.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <div>
                  <p className="text-sm font-medium text-ink">
                    {fullName(landlord.first_name, landlord.last_name)}
                  </p>
                  <p className="text-xs text-gray-ink">
                    {landlord.email} · granted {formatWhen(landlord.granted_at)}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="danger"
                  className="text-xs"
                  onClick={() => openRemoval(row, landlord)}
                >
                  Remove access
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-ink">No authorized landlords.</p>
        )}
      </div>
      <div>
        <p className="mb-2 text-sm font-semibold text-ink">Pending invitations</p>
        {row.pending_invitations.length > 0 ? (
          <ul className="divide-y divide-border">
            {row.pending_invitations.map(invitation => (
              <li
                key={invitation.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <div>
                  <p className="text-sm font-medium text-ink">{invitation.invitee_name}</p>
                  <p className="text-xs text-gray-ink">
                    {invitation.invitee_email} · sent {formatWhen(invitation.created_at)}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="text-xs"
                  disabled={revokePending}
                  onClick={() =>
                    setRevokeTarget({
                      id: invitation.id,
                      name: invitation.invitee_name,
                      email: invitation.invitee_email,
                    })
                  }
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-ink">No pending invitations.</p>
        )}
      </div>
    </div>
  );
}
