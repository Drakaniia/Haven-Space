import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  MAINTENANCE_CATEGORIES,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_STATUSES,
  type MaintenanceCounts,
  type MaintenanceListQuery,
  type MaintenanceRequestSummary,
  type MaintenanceStatus,
} from '@haven-space/contracts/maintenance';
import { useAuth } from '../../auth/auth-context';
import { Button } from '../../../shared/ui/Button';
import { DataTable } from '../../../shared/ui/DataTable';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { SelectInput, TextInput } from '../../../shared/ui/Field';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import { formatDateTime } from '../../payments/payments';
import { listMaintenance } from '../maintenance.api';
import {
  CATEGORY_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  categoryLabel,
  locationLabel,
} from '../maintenance';
import { RequestDetailDrawer } from './RequestDetailDrawer';

const CARDS: { key: keyof MaintenanceCounts; label: string; status?: MaintenanceStatus }[] = [
  { key: 'total', label: 'Total' },
  { key: 'submitted', label: 'Submitted', status: 'submitted' },
  { key: 'acknowledged', label: 'Acknowledged', status: 'acknowledged' },
  { key: 'in_progress', label: 'In Progress', status: 'in_progress' },
  { key: 'resolved', label: 'Resolved', status: 'resolved' },
  { key: 'rejected', label: 'Rejected', status: 'rejected' },
];

function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);

    return () => clearTimeout(timer);
  }, [value, ms]);

  return debounced;
}

const priorityCell = (r: MaintenanceRequestSummary) => (
  <StatusBadge status={r.priority} label={PRIORITY_LABELS[r.priority]} />
);

export function LandlordMaintenancePage({ initialRequestId }: { initialRequestId?: number }) {
  const { token } = useAuth();
  const { toasts, push, dismiss } = useToasts();
  const [filters, setFilters] = useState<MaintenanceListQuery>({});
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<number | null>(initialRequestId ?? null);
  const q = useDebounced(search.trim());

  const params = { ...filters, q: q || undefined };
  const query = useQuery({
    queryKey: ['maintenance', 'landlord', 'list', params],
    queryFn: () => listMaintenance(token!, 'landlord', params),
    enabled: Boolean(token),
    placeholderData: previous => previous,
  });
  const rows = query.data?.data ?? [];
  const counts = query.data?.counts;

  // Property and room options come from what is loaded; the API filters by id.
  const properties = useMemo(
    () => [...new Map(rows.map(r => [r.property_id, r.property_name])).entries()],
    [rows]
  );
  const rooms = useMemo(
    () => [
      ...new Map(
        rows.filter(r => r.room_id).map(r => [r.room_id!, `${r.property_name} · ${r.room_label}`])
      ).entries(),
    ],
    [rows]
  );

  const set = (patch: Partial<MaintenanceListQuery>) => setFilters(f => ({ ...f, ...patch }));
  const num = (value: string) => (value ? Number(value) : undefined);
  const filtered = Object.values(filters).some(Boolean) || q !== '';

  const columns = [
    { header: 'Request ID', cell: (r: MaintenanceRequestSummary) => r.reference },
    { header: 'Title', cell: (r: MaintenanceRequestSummary) => r.title },
    { header: 'Boarder', cell: (r: MaintenanceRequestSummary) => r.boarder_name },
    { header: 'Property', cell: (r: MaintenanceRequestSummary) => r.property_name },
    {
      header: 'Room / Location',
      cell: (r: MaintenanceRequestSummary) => r.room_label ?? locationLabel(r),
    },
    { header: 'Category', cell: categoryLabel },
    { header: 'Priority', cell: priorityCell },
    { header: 'Date', cell: (r: MaintenanceRequestSummary) => formatDateTime(r.created_at) },
    {
      header: 'Status',
      cell: (r: MaintenanceRequestSummary) => (
        <StatusBadge status={r.status} label={STATUS_LABELS[r.status]} />
      ),
    },
    {
      header: '',
      cell: (r: MaintenanceRequestSummary) => (
        <Button size="sm" variant="outline" onClick={() => setOpenId(r.id)}>
          View Details
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Maintenance"
        subtitle="Requests from your boarders, newest and most urgent first."
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {CARDS.map(card => (
          <button
            key={card.key}
            type="button"
            aria-pressed={filters.status === card.status && Boolean(card.status)}
            onClick={() => set({ status: card.status })}
            className={`rounded-2xl border bg-surface p-4 text-left shadow-card transition-colors hover:bg-mint/40 ${
              filters.status === card.status && card.status ? 'border-primary' : 'border-border/80'
            }`}
          >
            <span className="block text-xs font-semibold text-gray-ink">{card.label}</span>
            <span className="mt-1 block text-2xl font-semibold text-ink">
              {counts ? counts[card.key] : '–'}
            </span>
          </button>
        ))}
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TextInput
          aria-label="Search requests"
          placeholder="Search title, ID or boarder"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <SelectInput
          aria-label="Property"
          value={filters.property_id ?? ''}
          onChange={e => set({ property_id: num(e.target.value) })}
        >
          <option value="">All properties</option>
          {properties.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SelectInput>
        <SelectInput
          aria-label="Room"
          value={filters.room_id ?? ''}
          onChange={e => set({ room_id: num(e.target.value) })}
        >
          <option value="">All rooms</option>
          {rooms.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectInput>
        <SelectInput
          aria-label="Status"
          value={filters.status ?? ''}
          onChange={e => set({ status: (e.target.value || undefined) as MaintenanceStatus })}
        >
          <option value="">All statuses</option>
          {MAINTENANCE_STATUSES.map(s => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </SelectInput>
        <SelectInput
          aria-label="Category"
          value={filters.category ?? ''}
          onChange={e => set({ category: (e.target.value || undefined) as never })}
        >
          <option value="">All categories</option>
          {MAINTENANCE_CATEGORIES.map(c => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </SelectInput>
        <SelectInput
          aria-label="Priority"
          value={filters.priority ?? ''}
          onChange={e => set({ priority: (e.target.value || undefined) as never })}
        >
          <option value="">All priorities</option>
          {MAINTENANCE_PRIORITIES.map(p => (
            <option key={p} value={p}>
              {PRIORITY_LABELS[p]}
            </option>
          ))}
        </SelectInput>
        <TextInput
          type="date"
          aria-label="From date"
          value={filters.from ?? ''}
          onChange={e => set({ from: e.target.value || undefined })}
        />
        <TextInput
          type="date"
          aria-label="To date"
          value={filters.to ?? ''}
          onChange={e => set({ to: e.target.value || undefined })}
        />
      </div>

      {query.isLoading ? <Skeleton className="h-40 w-full" /> : null}
      {query.isError ? <ErrorState message="Maintenance requests could not be loaded." /> : null}
      {query.isSuccess && rows.length === 0 ? (
        <EmptyState
          title={filtered ? 'No matching requests' : 'No maintenance requests yet'}
          description={
            filtered ? 'Try clearing a filter.' : 'Requests from your boarders will appear here.'
          }
        />
      ) : null}

      {rows.length > 0 ? (
        <>
          <div className="hidden md:block">
            <DataTable rows={rows} columns={columns} keyFor={r => r.id} />
          </div>
          <ul className="space-y-3 md:hidden">
            {rows.map(r => (
              <li
                key={r.id}
                className={`rounded-2xl border bg-surface p-4 shadow-card ${
                  r.priority === 'urgent' && r.status !== 'resolved'
                    ? 'border-critical-border'
                    : 'border-border/80'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-gray-ink">{r.reference}</p>
                    <p className="font-semibold text-ink">{r.title}</p>
                    <p className="text-sm text-gray-ink">
                      {r.boarder_name} · {r.property_name}
                      {r.room_label ? ` · ${r.room_label}` : ''}
                    </p>
                  </div>
                  <StatusBadge status={r.status} label={STATUS_LABELS[r.status]} />
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs text-gray-ink">
                    {priorityCell(r)} {formatDateTime(r.created_at)}
                  </span>
                  <Button size="sm" variant="outline" onClick={() => setOpenId(r.id)}>
                    View Details
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {openId !== null ? (
        <RequestDetailDrawer
          role="landlord"
          requestId={openId}
          onClose={() => setOpenId(null)}
          onNotify={push}
        />
      ) : null}
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
