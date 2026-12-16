import { Link } from '@tanstack/react-router';
import type { AdminSectionKey } from '../../../../shared/navigation/nav';
import type { AdminAuditLogEntry } from '@haven-space/contracts/admin';
import { Icon } from '../../../../shared/ui/Icon';
import { Skeleton } from '../../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../../shared/ui/StatusBadge';
import { auditActor, describeAuditEntry } from '../audit-format';
import { dayLabel, formatTime } from '../sections';

export interface QueueItem {
  key: string;
  tab: AdminSectionKey;
  icon: string;
  title: string;
  description: string;
  /** `undefined` while a secondary query is loading or failed. */
  count: number | undefined;
  loading?: boolean;
  failed?: boolean;
  cta: string;
}

export function QueueRow({ item }: { item: QueueItem }) {
  const hasWork = (item.count ?? 0) > 0;
  return (
    <Link
      to="/admin"
      search={{ tab: item.tab }}
      className="group flex items-center gap-4 px-4 py-4 transition-colors hover:bg-cream/70 focus-visible:bg-cream/70 sm:px-5"
    >
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
          hasWork ? 'bg-warning-tint text-warning-ink' : 'bg-subtle text-muted'
        }`}
      >
        <Icon name={item.icon} size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block font-semibold ${hasWork ? 'text-ink' : 'text-gray-ink'}`}>
          {item.title}
        </span>
        <span className="mt-0.5 block text-sm text-gray-ink">
          {item.failed
            ? "Couldn't count this queue — open the section to check."
            : item.description}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-3">
        {item.loading ? (
          <Skeleton className="h-7 w-8" />
        ) : (
          <span
            className={`tabular font-display text-[1.75rem] font-medium leading-none tracking-[-0.02em] ${
              hasWork ? 'text-ink' : 'text-muted'
            }`}
          >
            {item.count ?? '—'}
            <span className="sr-only"> waiting</span>
          </span>
        )}
        <span className="hidden text-sm font-semibold text-primary group-hover:underline md:inline">
          {hasWork ? item.cta : 'Open'}
        </span>
        <Icon name="chevronRight" size={16} className="text-muted" />
      </span>
    </Link>
  );
}

/** Users split by role as one proportional bar plus a legend (real counts only). */
export function PeopleBreakdown({
  total,
  boarders,
  landlords,
  admins,
}: {
  total: number;
  boarders: number;
  landlords: number;
  admins: number;
}) {
  const parts = [
    { label: 'Boarders', value: boarders, swatch: 'bg-primary-strong' },
    { label: 'Landlords', value: landlords, swatch: 'bg-primary-light' },
    { label: 'Admins', value: admins, swatch: 'bg-border-strong' },
  ];
  return (
    <div className="mt-4">
      <p className="flex items-baseline gap-2">
        <span className="tabular font-display text-[2rem] font-medium leading-none tracking-[-0.02em] text-ink">
          {total}
        </span>
        <span className="text-sm text-gray-ink">{total === 1 ? 'account' : 'accounts'}</span>
        <Link
          to="/admin"
          search={{ tab: 'users' }}
          className="ml-auto text-sm font-semibold text-primary hover:underline"
        >
          Manage users
        </Link>
      </p>
      {total > 0 ? (
        <div
          className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-subtle"
          role="img"
          aria-label={parts.map(p => `${p.value} ${p.label.toLowerCase()}`).join(', ')}
        >
          {parts.map(part =>
            part.value > 0 ? (
              <span
                key={part.label}
                className={`${part.swatch} h-full border-r-2 border-surface last:border-r-0`}
                style={{ width: `${(part.value / total) * 100}%` }}
              />
            ) : null
          )}
        </div>
      ) : null}
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-gray-ink" aria-hidden="true">
        {parts.map(part => (
          <li key={part.label} className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${part.swatch}`} />
            <span className="tabular font-semibold text-ink">{part.value}</span> {part.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Figure({
  label,
  value,
  sub,
  to,
}: {
  label: string;
  value: number | string;
  sub?: string;
  to?: AdminSectionKey;
}) {
  return (
    <div className="bg-surface px-4 py-3">
      <dt className="text-xs font-medium text-gray-ink">{label}</dt>
      <dd className="tabular mt-1 text-xl font-semibold tracking-[-0.01em] text-ink">{value}</dd>
      {sub ? (
        <dd className="mt-0.5 text-xs text-gray-ink">
          {to ? (
            <Link to="/admin" search={{ tab: to }} className="text-primary hover:underline">
              {sub}
            </Link>
          ) : (
            sub
          )}
        </dd>
      ) : null}
    </div>
  );
}

export function RecentActivity({
  isLoading,
  error,
  entries,
}: {
  isLoading: boolean;
  error: Error | null;
  entries: AdminAuditLogEntry[];
}) {
  if (isLoading) {
    return (
      <div className="mt-4 space-y-3" aria-busy="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );
  }
  if (error) {
    return (
      <p className="mt-4 text-sm text-error-ink">
        Couldn't load recent activity ({error.message}). The full log may still open.
      </p>
    );
  }
  if (entries.length === 0) {
    return (
      <p className="mt-4 text-sm text-gray-ink">
        No admin actions recorded yet. Approvals, moderation and account changes will appear here.
      </p>
    );
  }
  return (
    <ol className="mt-3 divide-y divide-border/70">
      {entries.map(entry => {
        const description = describeAuditEntry(entry);
        return (
          <li key={entry.id} className="flex items-start justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">{description.summary}</p>
              <p className="mt-0.5 truncate text-xs text-gray-ink">
                {auditActor(entry)} · {dayLabel(entry.created_at)}, {formatTime(entry.created_at)}
              </p>
            </div>
            <StatusBadge status={description.status} label={description.label} />
          </li>
        );
      })}
    </ol>
  );
}
