import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Field, TextArea } from '../../../shared/ui/Field';
import { Icon } from '../../../shared/ui/Icon';

type RemoveTarget = { id: number; name: string };

function formatWhen(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

export function AuthorizedLandlordsCard({
  authorizedLandlords,
  setRemoveTarget,
  setRemoveReason,
  setRemoveError,
}: {
  authorizedLandlords: Array<{ id: number; name: string; email: string; granted_at: string }>;
  setRemoveTarget: (target: RemoveTarget | null) => void;
  setRemoveReason: (reason: string) => void;
  setRemoveError: (error: string | null) => void;
}) {
  return (
    <Card className="mt-6">
      <div className="mb-3 flex items-center gap-3">
        <Icon name="users" size={22} className="shrink-0" />
        <div>
          <h2 className="font-semibold tracking-tight text-ink">Authorized landlords</h2>
          <p className="text-sm text-gray-ink">
            Landlords who can also manage this property. You can remove access at any time. Only the
            Haven Space Admin can invite new landlords.
          </p>
        </div>
      </div>
      {authorizedLandlords.length > 0 ? (
        <ul className="divide-y divide-border rounded-xl border border-border/70">
          {authorizedLandlords.map(landlord => (
            <li
              key={landlord.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
            >
              <div>
                <p className="text-sm font-medium text-ink">{landlord.name}</p>
                <p className="text-xs text-gray-ink">
                  {landlord.email} · granted {formatWhen(landlord.granted_at)}
                </p>
              </div>
              <Button
                type="button"
                variant="danger"
                size="sm"
                className="text-xs"
                onClick={() => {
                  setRemoveTarget({ id: landlord.id, name: landlord.name });
                  setRemoveReason('');
                  setRemoveError(null);
                }}
              >
                Remove access
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-gray-ink">No other landlords have access to this property.</p>
      )}
    </Card>
  );
}

export function RemoveAccessDialog({
  detail,
  removeTarget,
  setRemoveTarget,
  removeReason,
  setRemoveReason,
  removeError,
  setRemoveError,
  removeAccess,
}: {
  detail: Record<string, unknown>;
  removeTarget: RemoveTarget | null;
  setRemoveTarget: (target: RemoveTarget | null) => void;
  removeReason: string;
  setRemoveReason: (reason: string) => void;
  removeError: string | null;
  setRemoveError: (error: string | null) => void;
  removeAccess: {
    isPending: boolean;
    mutate: (variables: { landlordId: number; reason: string }) => void;
  };
}) {
  return (
    <ConfirmDialog
      open={removeTarget !== null}
      title="Remove access"
      message={
        <div className="space-y-3">
          <p>
            Remove <strong className="font-medium text-ink">{removeTarget?.name}</strong> from{' '}
            <strong className="font-medium text-ink">
              {String(detail.name ?? 'this property')}
            </strong>
            ? They will lose access immediately. Rooms, tenants, payments and announcements they
            created stay with this property.
          </p>
          {removeError ? <ErrorState message={removeError} /> : null}
          <Field label="Reason (optional)" htmlFor="remove-access-reason">
            <TextArea
              id="remove-access-reason"
              rows={3}
              maxLength={200}
              placeholder="Why are you removing access?"
              disabled={removeAccess.isPending}
              value={removeReason}
              onChange={e => setRemoveReason(e.target.value)}
            />
          </Field>
        </div>
      }
      confirmLabel="Remove access"
      busy={removeAccess.isPending}
      onConfirm={() => {
        if (!removeTarget) return;
        removeAccess.mutate({ landlordId: removeTarget.id, reason: removeReason });
      }}
      onCancel={() => {
        if (removeAccess.isPending) return;
        setRemoveTarget(null);
        setRemoveReason('');
        setRemoveError(null);
      }}
    />
  );
}
