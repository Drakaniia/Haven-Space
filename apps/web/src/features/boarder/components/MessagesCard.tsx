import { Link } from '@tanstack/react-router';
import { Avatar } from '../../../shared/ui/Avatar';
import { buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { Skeleton } from '../../../shared/ui/Skeleton';
import {
  counterpartName,
  messagePreview,
  relativeTime,
  unreadTotal,
} from '../../messages/messages';
import type { MessageThread } from '@haven-space/contracts/messages';

export function MessagesCard({
  isLoading,
  isError,
  rows,
}: {
  isLoading: boolean;
  isError: boolean;
  rows: MessageThread[];
}) {
  const unread = unreadTotal(rows);
  const latest = [...rows].sort((left, right) =>
    left.last_message_at < right.last_message_at ? 1 : -1
  )[0];

  return (
    <Card padding="p-6" className="flex flex-col">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-medium tracking-[-0.01em] text-ink">
          <Icon name="chat" size={20} className="text-primary" />
          Messages
        </h2>
        {unread > 0 ? (
          <span className="tabular rounded-full bg-clay px-2.5 py-0.5 text-xs font-bold text-white">
            {unread} unread
          </span>
        ) : null}
      </div>

      <div className="mt-4 flex-1">
        {isLoading ? (
          <div className="flex items-center gap-3">
            <Skeleton className="h-10 w-10 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-1/3" />
              <Skeleton className="h-3 w-2/3" />
            </div>
          </div>
        ) : isError ? (
          <p className="text-sm text-gray-ink">
            Messages couldn&apos;t load. Open the inbox to retry.
          </p>
        ) : !latest ? (
          <p className="text-sm text-gray-ink">
            No conversations yet. Questions about your room or a payment? Your landlord is one
            message away.
          </p>
        ) : (
          <Link
            to="/boarder/messages/$threadId"
            params={{ threadId: String(latest.id) }}
            className="-mx-2 flex items-start gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-subtle"
          >
            <Avatar
              user={{
                avatar_url: latest.counterpart_avatar_url,
                first_name: latest.counterpart_first_name,
                last_name: latest.counterpart_last_name,
              }}
              size={40}
            />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span
                  className={`truncate text-sm text-ink ${
                    latest.unread_count > 0 ? 'font-bold' : 'font-semibold'
                  }`}
                >
                  {counterpartName(latest)}
                </span>
                <span className="shrink-0 text-xs text-muted">
                  {relativeTime(latest.last_message_at)}
                </span>
              </span>
              <span
                className={`mt-0.5 block truncate text-sm ${
                  latest.unread_count > 0 ? 'text-ink' : 'text-gray-ink'
                }`}
              >
                {messagePreview(latest.last_body, latest.last_attachment_count)}
              </span>
            </span>
          </Link>
        )}
      </div>

      <div className="mt-5">
        <Link to="/boarder/messages" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
          Open inbox
        </Link>
      </div>
    </Card>
  );
}
