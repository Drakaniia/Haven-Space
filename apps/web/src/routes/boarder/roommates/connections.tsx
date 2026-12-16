import { useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import {
  RoommatePhoto,
  errorMessage,
  formatDay,
} from '../../../features/roommates/components/RoommateBits';
import {
  OCCUPATION_LABEL,
  disconnectRoommate,
  listRoommateConnections,
  openRoommateThread,
  type RoommateRequest,
} from '../../../features/roommates/roommates.api';
import { useAuth } from '../../../features/auth/auth-context';
import {
  ProposalList,
  RoomFinder,
  type PushToast,
} from '../../../features/roommates/components/RoommateProposals';

export const Route = createFileRoute('/boarder/roommates/connections')({
  component: MyRoommatesPage,
});

/** My Roommates (issue #101 §7–§8): connections, messaging, and Find a Room Together. */
function MyRoommatesPage() {
  const { token } = useAuth();
  const { toasts, push, dismiss } = useToasts();
  const query = useQuery({
    queryKey: ['roommates', 'connections'],
    queryFn: () => listRoommateConnections(token!),
    enabled: Boolean(token),
  });
  const rows = query.data?.data ?? [];
  const active = rows.filter(row => !row.ended_at);
  const past = rows.filter(row => row.ended_at);

  return (
    <div className="space-y-6">
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      <PageHeader
        title="My Roommates"
        icon="users"
        subtitle="Message the boarders you connected with, and pick a room to apply for together."
      />

      {query.isLoading ? (
        <Skeleton className="h-48 rounded-2xl" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error, 'Could not load your roommates.')} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="users"
          title="No roommates yet"
          description="When a boarder accepts your request, or you accept theirs, they show up here."
          action={
            <Link
              to="/boarder/roommates"
              className="text-sm font-semibold text-primary hover:underline"
            >
              Find roommates
            </Link>
          }
        />
      ) : (
        <>
          {active.map(row => (
            <ConnectionCard key={row.id} connection={row} push={push} />
          ))}
          {past.length > 0 ? (
            <section aria-labelledby="past-roommates" className="space-y-3">
              <h2 id="past-roommates" className="text-sm font-semibold text-muted">
                Past roommates
              </h2>
              {past.map(row => (
                <ConnectionCard key={row.id} connection={row} push={push} />
              ))}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function ConnectionCard({ connection, push }: { connection: RoommateRequest; push: PushToast }) {
  const { token } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [findingRoom, setFindingRoom] = useState(false);
  const ended = Boolean(connection.ended_at);
  const person = connection.counterpart;

  const message = useMutation({
    mutationFn: () => openRoommateThread(token!, connection.id),
    onSuccess: response =>
      navigate({
        to: '/boarder/messages/$threadId',
        params: { threadId: String(response.data.thread_id) },
      }),
    onError: (error: Error) =>
      push({ tone: 'error', message: errorMessage(error, 'Could not open the conversation.') }),
  });
  const disconnect = useMutation({
    mutationFn: () => disconnectRoommate(token!, connection.id),
    onSuccess: () => {
      setConfirmDisconnect(false);
      void queryClient.invalidateQueries({ queryKey: ['roommates'] });
      push({ tone: 'success', message: `You disconnected from ${person.display_name}.` });
    },
    onError: (error: Error) => {
      setConfirmDisconnect(false);
      push({ tone: 'error', message: errorMessage(error, 'Could not disconnect.') });
    },
  });

  return (
    <Card className={ended ? 'opacity-75' : ''}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <RoommatePhoto name={person.display_name} url={person.photo_url} />
        <div className="min-w-0 flex-1">
          <Link
            to="/boarder/roommates/$userId"
            params={{ userId: String(person.user_id) }}
            className="font-semibold text-ink underline-offset-4 hover:text-primary hover:underline"
          >
            {person.display_name}
          </Link>
          <p className="text-sm text-gray-ink">
            {[
              person.occupation_type ? OCCUPATION_LABEL[person.occupation_type] : null,
              person.preferred_city,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p className="mt-1 text-xs text-muted">
            {ended
              ? `Disconnected ${formatDay(connection.ended_at!)}`
              : `Connected ${formatDay(connection.responded_at ?? connection.created_at)}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ended ? (
            connection.thread_id ? (
              <Link
                to="/boarder/messages/$threadId"
                params={{ threadId: String(connection.thread_id) }}
                className="text-sm font-semibold text-primary hover:underline"
              >
                View past messages
              </Link>
            ) : null
          ) : (
            <>
              <Button size="sm" onClick={() => message.mutate()} disabled={message.isPending}>
                Message
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setFindingRoom(value => !value)}
                aria-expanded={findingRoom}
              >
                {findingRoom ? 'Hide rooms' : 'Find a room together'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDisconnect(true)}>
                Disconnect
              </Button>
            </>
          )}
        </div>
      </div>

      {!ended ? <ProposalList connectionId={connection.id} push={push} /> : null}
      {!ended && findingRoom ? (
        <RoomFinder connectionId={connection.id} partnerName={person.display_name} push={push} />
      ) : null}

      <ConfirmDialog
        open={confirmDisconnect}
        title={`Disconnect from ${person.display_name}?`}
        message="You will no longer be able to message each other or apply for rooms together. Pending room proposals are cancelled. Applications already sent are not affected."
        confirmLabel="Disconnect"
        cancelLabel="Stay connected"
        destructive
        busy={disconnect.isPending}
        onConfirm={() => disconnect.mutate()}
        onCancel={() => setConfirmDisconnect(false)}
      />
    </Card>
  );
}
