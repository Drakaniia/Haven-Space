import type {
  LandlordAmenitiesResponse,
  PaidAmenity,
  TenancyAmenity,
} from '@haven-space/contracts/payments';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { Icon } from '../../../shared/ui/Icon';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { formatPaymentDate, formatPeso } from '../payments';
import { amenityPriceLabel, billingModelLabel } from './amenity-presets';

type AmenitiesData = LandlordAmenitiesResponse['data'];

interface MutationHandle<T> {
  isPending: boolean;
  mutate: (variables: T) => void;
}

export function AmenityPendingRequests({
  data,
  pendingCount,
  approveSub,
  approveUsage,
  setRejecting,
}: {
  data: AmenitiesData;
  pendingCount: number;
  approveSub: MutationHandle<number>;
  approveUsage: MutationHandle<number>;
  setRejecting: (target: { kind: 'subscription' | 'usage'; id: number; label: string }) => void;
}) {
  return (
    <Card>
      <h2 className="font-semibold text-ink">Pending requests ({pendingCount})</h2>
      <div className="mt-3 divide-y divide-border/80">
        {data.pending_requests.subscriptions.map(req => (
          <div
            key={`sub-${req.id}`}
            className="flex flex-wrap items-center justify-between gap-3 py-3"
          >
            <div>
              <p className="font-medium text-ink">
                {req.boarder_name} · {req.amenity_name}
                {req.quantity > 1 ? ` ×${req.quantity}` : ''}
              </p>
              <p className="text-xs text-gray-ink">
                {req.room_title} · {formatPeso(req.unit_price_snapshot * req.quantity)} (
                {billingModelLabel(req.billing_model_snapshot)})
                {req.notes ? ` · “${req.notes}”` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={approveSub.isPending}
                onClick={() => approveSub.mutate(req.id)}
              >
                Approve & Bill
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setRejecting({
                    kind: 'subscription',
                    id: req.id,
                    label: req.amenity_name,
                  })
                }
              >
                Decline
              </Button>
            </div>
          </div>
        ))}

        {data.pending_requests.usage.map(req => (
          <div
            key={`use-${req.id}`}
            className="flex flex-wrap items-center justify-between gap-3 py-3"
          >
            <div>
              <p className="font-medium text-ink">
                {req.boarder_name} · {req.amenity_name} ({req.quantity} {req.unit_label})
              </p>
              <p className="text-xs text-gray-ink">
                {req.room_title} · {formatPeso(req.total_amount)} ·{' '}
                {formatPaymentDate(req.usage_date)}
                {req.notes ? ` · “${req.notes}”` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={approveUsage.isPending}
                onClick={() => approveUsage.mutate(req.id)}
              >
                Confirm & Bill
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setRejecting({
                    kind: 'usage',
                    id: req.id,
                    label: req.amenity_name,
                  })
                }
              >
                Decline
              </Button>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function AmenityCatalogSection({
  data,
  addStarterPresets,
  toggleActive,
  setCatalogModal,
  setAssigning,
  setLogging,
  setDeleting,
}: {
  data: AmenitiesData;
  addStarterPresets: { isPending: boolean; mutate: () => void };
  toggleActive: MutationHandle<PaidAmenity>;
  setCatalogModal: (modal: { open: boolean; editing: PaidAmenity | null }) => void;
  setAssigning: (item: PaidAmenity) => void;
  setLogging: (item: PaidAmenity) => void;
  setDeleting: (item: PaidAmenity) => void;
}) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-medium text-ink">Property catalog</h2>
        {data.catalog.length === 0 ? (
          <Button
            size="sm"
            variant="outline"
            disabled={addStarterPresets.isPending}
            onClick={() => addStarterPresets.mutate()}
          >
            Add 5 common presets
          </Button>
        ) : null}
      </div>

      {data.catalog.length === 0 ? (
        <EmptyState
          icon="sparkles"
          title="No paid amenities configured"
          description="Add recurring add-ons like AC, mini-fridges, parking slots, or per-use services like laundry and sub-metered kWh."
          action={
            <Button onClick={() => setCatalogModal({ open: true, editing: null })}>
              Add first amenity
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {data.catalog.map(item => (
            <Card key={item.id} className={item.is_active ? '' : 'opacity-70'}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-mint text-primary">
                    <Icon name={item.icon} size={20} />
                  </span>
                  <div>
                    <h3 className="font-semibold text-ink">{item.name}</h3>
                    <p className="text-xs text-gray-ink">
                      {billingModelLabel(item.billing_model)} · {amenityPriceLabel(item)}
                    </p>
                  </div>
                </div>
                <StatusBadge
                  status={item.is_active ? 'active' : 'draft'}
                  label={item.is_active ? 'Active' : 'Archived'}
                />
              </div>

              {item.description ? (
                <p className="mt-3 text-sm text-gray-ink">{item.description}</p>
              ) : null}

              <div className="mt-3 flex flex-wrap gap-3 text-xs text-gray-ink">
                <span>
                  Slots:{' '}
                  {item.max_slots !== null
                    ? `${item.active_slots} / ${item.max_slots}`
                    : 'Unlimited'}
                </span>
                <span>
                  Boarder requests: {item.allow_boarder_request ? 'Allowed' : 'Landlord only'}
                </span>
              </div>

              <div className="mt-4 flex flex-wrap gap-2 border-t border-border/70 pt-3">
                {item.is_active ? (
                  item.billing_model === 'per_use' ? (
                    <Button size="sm" onClick={() => setLogging(item)}>
                      Log usage
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => setAssigning(item)}>
                      Assign
                    </Button>
                  )
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setCatalogModal({ open: true, editing: item })}
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={toggleActive.isPending}
                  onClick={() => toggleActive.mutate(item)}
                >
                  {item.is_active ? 'Archive' : 'Reactivate'}
                </Button>
                <Button size="sm" variant="dangerGhost" onClick={() => setDeleting(item)}>
                  Delete
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

export function AmenityActivitySection({
  data,
  tab,
  setTab,
  setEditingSub,
  cancelSub,
}: {
  data: AmenitiesData;
  tab: 'subscriptions' | 'history';
  setTab: (tab: 'subscriptions' | 'history') => void;
  setEditingSub: (sub: TenancyAmenity) => void;
  cancelSub: MutationHandle<number>;
}) {
  return (
    <section className="space-y-3">
      <div className="flex gap-2">
        <Button
          size="sm"
          variant={tab === 'subscriptions' ? 'primary' : 'outline'}
          onClick={() => setTab('subscriptions')}
        >
          Subscriptions ({data.subscriptions.length})
        </Button>
        <Button
          size="sm"
          variant={tab === 'history' ? 'primary' : 'outline'}
          onClick={() => setTab('history')}
        >
          Usage history ({data.usage_logs.length})
        </Button>
      </div>

      {tab === 'subscriptions' ? (
        <Card>
          {data.subscriptions.length === 0 ? (
            <p className="text-sm text-gray-ink">No boarder amenity subscriptions yet.</p>
          ) : (
            <div className="divide-y divide-border/80">
              {data.subscriptions.map(sub => (
                <div
                  key={sub.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-ink">
                        {sub.boarder_name} · {sub.amenity_name}
                        {sub.quantity > 1 ? ` ×${sub.quantity}` : ''}
                      </p>
                      <StatusBadge status={sub.status} label={sub.status.replace('_', ' ')} />
                    </div>
                    <p className="text-xs text-gray-ink">
                      {sub.room_title} · {formatPeso(sub.unit_price_snapshot)} each
                      {sub.next_bill_date
                        ? ` · Next bill ${formatPaymentDate(sub.next_bill_date)}`
                        : ''}
                    </p>
                  </div>
                  {sub.status === 'active' ? (
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" onClick={() => setEditingSub(sub)}>
                        Update rate/qty
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={cancelSub.isPending}
                        onClick={() => cancelSub.mutate(sub.id)}
                      >
                        End
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : (
        <Card>
          {data.usage_logs.length === 0 ? (
            <p className="text-sm text-gray-ink">No per-use or metered usage logged yet.</p>
          ) : (
            <div className="divide-y divide-border/80">
              {data.usage_logs.map(log => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <p className="font-medium text-ink">
                      {log.boarder_name} · {log.amenity_name} ({log.quantity} {log.unit_label})
                    </p>
                    <p className="text-xs text-gray-ink">
                      {log.room_title} · {formatPaymentDate(log.usage_date)}
                      {log.previous_reading !== null && log.current_reading !== null
                        ? ` · Meter ${log.previous_reading}→${log.current_reading}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="tabular font-semibold text-ink">
                      {formatPeso(log.total_amount)}
                    </span>
                    <StatusBadge
                      status={log.payment_status ?? log.status}
                      label={(log.payment_status ?? log.status).replace('_', ' ')}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </section>
  );
}
