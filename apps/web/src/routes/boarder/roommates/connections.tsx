import { useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Field, TextArea, TextInput } from '../../../shared/ui/Field';
import { Modal } from '../../../shared/ui/Modal';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import { RoommatePhoto, errorMessage, formatDay } from '../../../features/roommates/components/RoommateBits';
import {
  OCCUPATION_LABEL,
  disconnectRoommate,
  listPairRooms,
  listRoomProposals,
  listRoommateConnections,
  openRoommateThread,
  proposeRoom,
  respondRoomProposal,
  type PairRoom,
  type RoomProposal,
  type RoommateRequest,
} from '../../../features/roommates/roommates.api';
import { useAuth } from '../../../features/auth/auth-context';
import { formatPeso } from '../../../features/payments/payments';

export const Route = createFileRoute('/boarder/roommates/connections')({
  component: MyRoommatesPage,
});

type PushToast = ReturnType<typeof useToasts>['push'];

const PROPOSAL_LABEL: Record<RoomProposal['status'], string> = {
  pending: 'Waiting',
  accepted: 'Applied',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

const PROPOSAL_BADGE: Record<RoomProposal['status'], string> = {
  pending: 'pending',
  accepted: 'accepted',
  declined: 'rejected',
  cancelled: 'cancelled',
};

function roomName(room: Pick<PairRoom, 'room_title' | 'room_number'>): string {
  return room.room_title ?? (room.room_number ? `Room ${room.room_number}` : 'Room');
}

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
            <Link to="/boarder/roommates" className="text-sm font-semibold text-primary hover:underline">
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
      navigate({ to: '/boarder/messages/$threadId', params: { threadId: String(response.data.thread_id) } }),
    onError: (error: Error) => push({ tone: 'error', message: errorMessage(error, 'Could not open the conversation.') }),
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
            {[person.occupation_type ? OCCUPATION_LABEL[person.occupation_type] : null, person.preferred_city]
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
              <Button size="sm" variant="outline" onClick={() => setFindingRoom(value => !value)} aria-expanded={findingRoom}>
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

/** Room proposals between the pair. Accepting one sends the joint application. */
function ProposalList({ connectionId, push }: { connectionId: number; push: PushToast }) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['roommates', 'proposals', connectionId],
    queryFn: () => listRoomProposals(token!, connectionId),
    enabled: Boolean(token),
  });
  const respond = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'accept' | 'decline' | 'cancel' }) =>
      respondRoomProposal(token!, id, action),
    onSuccess: (_data, { action }) => {
      void queryClient.invalidateQueries({ queryKey: ['roommates', 'proposals', connectionId] });
      void queryClient.invalidateQueries({ queryKey: ['applications'] });
      push({
        tone: 'success',
        message:
          action === 'accept'
            ? 'Joint application sent. The landlord will review it for both of you.'
            : action === 'decline'
              ? 'Room proposal declined.'
              : 'Room proposal cancelled.',
      });
    },
    onError: (error: Error) => {
      void queryClient.invalidateQueries({ queryKey: ['roommates', 'proposals', connectionId] });
      push({ tone: 'error', message: errorMessage(error, 'Could not update the proposal.') });
    },
  });

  const proposals = query.data?.data ?? [];
  if (query.isLoading || proposals.length === 0) return null;

  return (
    <div className="mt-5 border-t border-border pt-4">
      <h3 className="text-sm font-semibold text-ink">Room proposals</h3>
      <ul className="mt-3 space-y-3">
        {proposals.map(proposal => (
          <li key={proposal.id} className="flex flex-col gap-3 rounded-xl bg-cream p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink">
                {roomName(proposal)} · {proposal.property_title}
              </p>
              <p className="tabular text-sm text-gray-ink">
                {formatPeso(proposal.price)} / month{proposal.city ? ` · ${proposal.city}` : ''}
              </p>
              {proposal.message ? <p className="mt-1 text-sm text-ink">“{proposal.message}”</p> : null}
              <p className="mt-1 text-xs text-muted">
                {proposal.proposed_by_me ? 'You proposed' : 'Proposed to you'} {formatDay(proposal.created_at)}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <StatusBadge status={PROPOSAL_BADGE[proposal.status]} label={PROPOSAL_LABEL[proposal.status]} />
              {proposal.status === 'pending' && !proposal.proposed_by_me ? (
                <>
                  <Button
                    size="sm"
                    disabled={respond.isPending}
                    onClick={() => respond.mutate({ id: proposal.id, action: 'accept' })}
                  >
                    Accept &amp; apply
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={respond.isPending}
                    onClick={() => respond.mutate({ id: proposal.id, action: 'decline' })}
                  >
                    Decline
                  </Button>
                </>
              ) : null}
              {proposal.status === 'pending' && proposal.proposed_by_me ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={respond.isPending}
                  onClick={() => respond.mutate({ id: proposal.id, action: 'cancel' })}
                >
                  Cancel
                </Button>
              ) : null}
              {proposal.status === 'accepted' ? (
                <Link to="/boarder/applications" className="text-sm font-semibold text-primary hover:underline">
                  View application
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Find a Room Together (issue #101 §8): rooms with two free slots both may book. */
function RoomFinder({
  connectionId,
  partnerName,
  push,
}: {
  connectionId: number;
  partnerName: string;
  push: PushToast;
}) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const [cityInput, setCityInput] = useState('');
  const [city, setCity] = useState('');
  const [proposing, setProposing] = useState<PairRoom | null>(null);
  const [note, setNote] = useState('');
  const query = useQuery({
    queryKey: ['roommates', 'pair-rooms', connectionId, city],
    queryFn: () => listPairRooms(token!, connectionId, city),
    enabled: Boolean(token),
  });
  const propose = useMutation({
    mutationFn: (room: PairRoom) => proposeRoom(token!, connectionId, room.room_id, note.trim()),
    onSuccess: () => {
      setProposing(null);
      setNote('');
      void queryClient.invalidateQueries({ queryKey: ['roommates', 'proposals', connectionId] });
      push({ tone: 'success', message: `Proposal sent. Nothing is submitted until ${partnerName} agrees.` });
    },
    onError: (error: Error) => push({ tone: 'error', message: errorMessage(error, 'Could not propose this room.') }),
  });
  const rooms = query.data?.data ?? [];

  return (
    <div className="mt-5 border-t border-border pt-4">
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={event => {
          event.preventDefault();
          setCity(cityInput.trim());
        }}
      >
        <div className="flex-1">
          <Field label="City (optional)" htmlFor={`pair-city-${connectionId}`}>
            <TextInput
              id={`pair-city-${connectionId}`}
              value={cityInput}
              onChange={event => setCityInput(event.target.value)}
              placeholder="Any city"
            />
          </Field>
        </div>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>

      {query.isLoading ? (
        <Skeleton className="mt-4 h-32 rounded-2xl" />
      ) : query.isError ? (
        <div className="mt-4">
          <ErrorState message={errorMessage(query.error, 'Could not load rooms.')} />
        </div>
      ) : rooms.length === 0 ? (
        <p className="mt-4 text-sm text-gray-ink">
          No rooms with two free slots match both of you{city ? ` in ${city}` : ''} right now.
        </p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {rooms.map(room => (
            <li key={room.room_id} className="flex gap-3 rounded-xl border border-border p-3">
              {room.cover_photo ? (
                <img src={room.cover_photo} alt="" className="h-20 w-20 shrink-0 rounded-lg object-cover" />
              ) : null}
              <div className="min-w-0 flex-1">
                <Link
                  to="/rooms/$id"
                  params={{ id: String(room.property_id) }}
                  className="font-medium text-ink underline-offset-4 hover:text-primary hover:underline"
                >
                  {roomName(room)} · {room.property_title}
                </Link>
                <p className="tabular text-sm text-gray-ink">
                  {formatPeso(room.price)} / month{room.city ? ` · ${room.city}` : ''}
                </p>
                <p className="text-xs text-muted">
                  {room.free_slots} free slots
                  {room.within_both_budgets ? ' · Fits both budgets' : ' · Above one budget'}
                </p>
                <Button size="sm" className="mt-2" onClick={() => setProposing(room)}>
                  Propose to {partnerName}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal open={proposing !== null} title="Propose this room" onClose={() => setProposing(null)}>
        {proposing ? (
          <form
            className="space-y-4"
            onSubmit={event => {
              event.preventDefault();
              propose.mutate(proposing);
            }}
          >
            <p className="text-sm text-gray-ink">
              {roomName(proposing)} at {proposing.property_title}, {formatPeso(proposing.price)} / month.{' '}
              {partnerName} must accept before a joint application is sent to the landlord.
            </p>
            <Field label="Note (optional)" htmlFor="proposal-note">
              <TextArea
                id="proposal-note"
                rows={3}
                maxLength={1000}
                value={note}
                onChange={event => setNote(event.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setProposing(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={propose.isPending}>
                Send proposal
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
