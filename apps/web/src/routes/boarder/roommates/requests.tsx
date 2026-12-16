import { createFileRoute, Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import {
  RoommatePhoto,
  errorMessage,
  formatDay,
} from '../../../features/roommates/components/RoommateBits';
import {
  OCCUPATION_LABEL,
  listRoommateRequests,
  respondRoommateRequest,
  type RoommateRequest,
} from '../../../features/roommates/roommates.api';
import { useAuth } from '../../../features/auth/auth-context';

export const Route = createFileRoute('/boarder/roommates/requests')({
  component: RoommateRequestsPage,
});

type Action = 'accept' | 'reject' | 'cancel';

const STATUS_LABEL: Record<RoommateRequest['status'], string> = {
  pending: 'Pending',
  accepted: 'Accepted',
  rejected: 'Declined',
  cancelled: 'Withdrawn',
};

function RoommateRequestsPage() {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const { toasts, push, dismiss } = useToasts();
  const query = useQuery({
    queryKey: ['roommates', 'requests'],
    queryFn: () => listRoommateRequests(token!),
    enabled: Boolean(token),
  });
  const respond = useMutation({
    mutationFn: ({ id, action }: { id: number; action: Action }) =>
      respondRoommateRequest(token!, id, action),
    onSuccess: (_data, { action }) => {
      void queryClient.invalidateQueries({ queryKey: ['roommates'] });
      push({
        tone: 'success',
        message:
          action === 'accept'
            ? 'Request accepted — you can now message each other.'
            : action === 'cancel'
            ? 'Request withdrawn.'
            : 'Request declined.',
      });
    },
    onError: (error: Error) => {
      void queryClient.invalidateQueries({ queryKey: ['roommates', 'requests'] });
      push({ tone: 'error', message: errorMessage(error, 'Could not update the request.') });
    },
  });

  const rows = query.data?.data ?? [];
  const incoming = rows.filter(row => row.direction === 'incoming');
  const outgoing = rows.filter(row => row.direction === 'outgoing');
  const act = (id: number, action: Action) => respond.mutate({ id, action });

  return (
    <div className="space-y-6">
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      <PageHeader
        title="Roommate Requests"
        icon="users"
        subtitle="Accept a request to connect and start messaging. Nothing is shared with landlords until you apply together."
      />

      {query.isLoading ? (
        <Skeleton className="h-48 rounded-2xl" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error, 'Could not load your requests.')} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="users"
          title="No roommate requests yet"
          description="Browse Roommate Finder and send a request to someone who fits."
        />
      ) : (
        <>
          <RequestList title="Received" rows={incoming} busy={respond.isPending} onAct={act} />
          <RequestList title="Sent" rows={outgoing} busy={respond.isPending} onAct={act} />
        </>
      )}
    </div>
  );
}

function RequestList({
  title,
  rows,
  busy,
  onAct,
}: {
  title: string;
  rows: RoommateRequest[];
  busy: boolean;
  onAct: (id: number, action: Action) => void;
}) {
  return (
    <section aria-labelledby={`requests-${title}`}>
      <h2 id={`requests-${title}`} className="mb-3 text-base font-semibold text-ink">
        {title} <span className="text-muted">({rows.length})</span>
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Nothing here.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map(row => (
            <li key={row.id}>
              <Card className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <RoommatePhoto
                    name={row.counterpart.display_name}
                    url={row.counterpart.photo_url}
                    size={48}
                  />
                  <div className="min-w-0">
                    <Link
                      to="/boarder/roommates/$userId"
                      params={{ userId: String(row.counterpart.user_id) }}
                      className="font-semibold text-ink hover:underline"
                    >
                      {row.counterpart.display_name}
                    </Link>
                    <p className="text-sm text-muted">
                      {[
                        row.counterpart.occupation_type
                          ? OCCUPATION_LABEL[row.counterpart.occupation_type]
                          : null,
                        row.counterpart.preferred_city,
                        formatDay(row.created_at),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {row.message ? (
                      <p className="mt-2 whitespace-pre-line text-sm text-gray-ink">
                        “{row.message}”
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {row.status !== 'pending' ? (
                    <StatusBadge
                      status={row.status === 'accepted' && row.ended_at ? 'ended' : row.status}
                      label={
                        row.status === 'accepted' && row.ended_at
                          ? 'Disconnected'
                          : STATUS_LABEL[row.status]
                      }
                    />
                  ) : row.direction === 'incoming' ? (
                    <>
                      <Button size="sm" disabled={busy} onClick={() => onAct(row.id, 'accept')}>
                        Accept
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => onAct(row.id, 'reject')}
                      >
                        Decline
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => onAct(row.id, 'cancel')}
                    >
                      Withdraw
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
