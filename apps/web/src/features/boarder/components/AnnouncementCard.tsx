import { Link } from '@tanstack/react-router';
import { buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { formatPaymentDate } from '../../payments/payments';
import type { Announcement } from '@haven-space/contracts/landlord';

export function AnnouncementCard({
  isLoading,
  isError,
  list,
}: {
  isLoading: boolean;
  isError: boolean;
  list: Announcement[];
}) {
  const latest = [...list].sort((left, right) => (left.created_at < right.created_at ? 1 : -1))[0];
  const unread = list.filter(item => !item.is_viewed).length;

  return (
    <Card padding="p-6" className="flex flex-col">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-medium tracking-[-0.01em] text-ink">
          <Icon name="announcement" size={20} className="text-primary" />
          From the house
        </h2>
        {unread > 0 ? <StatusBadge status="submitted" label={`${unread} new`} /> : null}
      </div>

      <div className="mt-4 flex-1">
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
          </div>
        ) : isError ? (
          <p className="text-sm text-gray-ink">
            Announcements couldn&apos;t load. Open the board to retry.
          </p>
        ) : !latest ? (
          <p className="text-sm text-gray-ink">
            No announcements yet. Notices from your landlord, like water interruptions or house
            meetings, will show up here.
          </p>
        ) : (
          <article>
            <p className="text-xs text-muted">
              {latest.category ? `${latest.category} · ` : ''}
              {formatPaymentDate(latest.created_at)}
              {latest.priority === 'high' ? ' · High priority' : ''}
            </p>
            <h3 className="mt-1 font-semibold text-ink">{latest.title}</h3>
            <p className="mt-1 line-clamp-3 text-sm leading-relaxed text-gray-ink">
              {latest.description ?? latest.body}
            </p>
          </article>
        )}
      </div>

      <div className="mt-5">
        <Link
          to="/boarder/announcements"
          className={buttonClasses({ variant: 'ghost', size: 'sm' })}
        >
          All announcements
        </Link>
      </div>
    </Card>
  );
}
