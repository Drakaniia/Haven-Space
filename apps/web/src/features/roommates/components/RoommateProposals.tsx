import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../shared/ui/Button';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Field, TextArea, TextInput } from '../../../shared/ui/Field';
import { Modal } from '../../../shared/ui/Modal';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { useToasts } from '../../../shared/ui/Toast';
import { errorMessage, formatDay } from './RoommateBits';
import {
  listPairRooms,
  listRoomProposals,
  proposeRoom,
  respondRoomProposal,
  type PairRoom,
  type RoomProposal,
} from '../roommates.api';
import { useAuth } from '../../auth/auth-context';
import { formatPeso } from '../../payments/payments';

export type PushToast = ReturnType<typeof useToasts>['push'];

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

/** Room proposals between the pair. Accepting one sends the joint application. */
export function ProposalList({ connectionId, push }: { connectionId: number; push: PushToast }) {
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
          <li
            key={proposal.id}
            className="flex flex-col gap-3 rounded-xl bg-cream p-3 sm:flex-row sm:items-center"
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink">
                {roomName(proposal)} · {proposal.property_title}
              </p>
              <p className="tabular text-sm text-gray-ink">
                {formatPeso(proposal.price)} / month{proposal.city ? ` · ${proposal.city}` : ''}
              </p>
              {proposal.message ? (
                <p className="mt-1 text-sm text-ink">“{proposal.message}”</p>
              ) : null}
              <p className="mt-1 text-xs text-muted">
                {proposal.proposed_by_me ? 'You proposed' : 'Proposed to you'}{' '}
                {formatDay(proposal.created_at)}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <StatusBadge
                status={PROPOSAL_BADGE[proposal.status]}
                label={PROPOSAL_LABEL[proposal.status]}
              />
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
                <Link
                  to="/boarder/applications"
                  className="text-sm font-semibold text-primary hover:underline"
                >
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
export function RoomFinder({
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
      push({
        tone: 'success',
        message: `Proposal sent. Nothing is submitted until ${partnerName} agrees.`,
      });
    },
    onError: (error: Error) =>
      push({ tone: 'error', message: errorMessage(error, 'Could not propose this room.') }),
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
                <img
                  src={room.cover_photo}
                  alt=""
                  className="h-20 w-20 shrink-0 rounded-lg object-cover"
                />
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
              {roomName(proposing)} at {proposing.property_title}, {formatPeso(proposing.price)} /
              month. {partnerName} must accept before a joint application is sent to the landlord.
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
