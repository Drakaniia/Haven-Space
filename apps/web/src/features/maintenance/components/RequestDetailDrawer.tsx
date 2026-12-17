import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MaintenanceStatus } from '@haven-space/contracts/maintenance';
import { useAuth } from '../../auth/auth-context';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { Drawer } from '../../../shared/ui/Drawer';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Field, TextArea } from '../../../shared/ui/Field';
import { Modal } from '../../../shared/ui/Modal';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { formatDateTime } from '../../payments/payments';
import {
  addMaintenanceComment,
  cancelMaintenance,
  getMaintenance,
  updateMaintenanceStatus,
  type MaintenanceRole,
} from '../maintenance.api';
import { ACTION_LABELS, STATUS_LABELS, categoryLabel, locationLabel } from '../maintenance';
import { PhotoGrid, PhotoPicker } from './PhotoPicker';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-gray-ink">{label}</dt>
      <dd className="mt-0.5 text-sm text-ink">{children}</dd>
    </div>
  );
}

/** One request, both roles: the API's `allowed_actions` decides which buttons show. */
export function RequestDetailDrawer({
  role,
  requestId,
  onClose,
  onNotify,
}: {
  role: MaintenanceRole;
  requestId: number;
  onClose: () => void;
  onNotify: (input: { tone: 'success' | 'error'; message: string }) => void;
}) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [statusTarget, setStatusTarget] = useState<'resolved' | 'rejected' | null>(null);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [replyPhotos, setReplyPhotos] = useState<File[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const key = ['maintenance', role, requestId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => getMaintenance(token!, role, requestId),
    enabled: Boolean(token),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['maintenance', role] });
  };
  const fail = (error: unknown) =>
    onNotify({ tone: 'error', message: error instanceof Error ? error.message : 'Try again.' });

  const cancel = useMutation({
    mutationFn: () => cancelMaintenance(token!, requestId),
    onSuccess: () => {
      setConfirmCancel(false);
      onNotify({ tone: 'success', message: 'Request cancelled' });
      refresh();
    },
    onError: fail,
  });
  const changeStatus = useMutation({
    mutationFn: (input: {
      status: 'acknowledged' | 'in_progress' | 'resolved' | 'rejected';
      note?: string;
    }) => updateMaintenanceStatus(token!, requestId, input),
    onSuccess: () => {
      setStatusTarget(null);
      setNote('');
      onNotify({ tone: 'success', message: 'Status updated' });
      refresh();
    },
    onError: fail,
  });
  const comment = useMutation({
    mutationFn: () => addMaintenanceComment(token!, role, requestId, reply.trim(), replyPhotos),
    onSuccess: () => {
      setReply('');
      setReplyPhotos([]);
      refresh();
    },
    onError: fail,
  });

  const request = query.data;
  const allowed = (request?.allowed_actions ?? []) as MaintenanceStatus[];
  const canCancel = allowed.includes('cancelled');
  const landlordActions = allowed.filter(
    (s): s is 'acknowledged' | 'in_progress' | 'resolved' | 'rejected' => s in ACTION_LABELS
  );

  function applyStatus(status: (typeof landlordActions)[number]) {
    if (status === 'resolved' || status === 'rejected') {
      setStatusTarget(status);
      return;
    }

    changeStatus.mutate({ status });
  }

  function confirmStatus() {
    if (statusTarget === 'rejected' && !note.trim()) {
      setNoteError('A reason is required to reject a request.');
      return;
    }

    setNoteError(null);
    changeStatus.mutate({ status: statusTarget!, note: note.trim() || undefined });
  }

  const footer =
    request && (canCancel || landlordActions.length > 0) ? (
      <div className="flex flex-wrap gap-2">
        {canCancel ? (
          <Button variant="dangerGhost" onClick={() => setConfirmCancel(true)}>
            Cancel request
          </Button>
        ) : null}
        {landlordActions.map(status => (
          <Button
            key={status}
            variant={
              status === 'rejected'
                ? 'dangerGhost'
                : status === 'resolved'
                ? 'primary'
                : 'secondary'
            }
            disabled={changeStatus.isPending}
            onClick={() => applyStatus(status)}
          >
            {ACTION_LABELS[status]}
          </Button>
        ))}
      </div>
    ) : undefined;

  return (
    <>
      <Drawer
        open
        width="lg"
        eyebrow={request?.reference ?? 'MAINTENANCE REQUEST'}
        title={request?.title ?? 'Maintenance request'}
        onClose={onClose}
        footer={footer}
        suspended={confirmCancel || statusTarget !== null}
      >
        {query.isLoading ? <Skeleton className="h-40 w-full" /> : null}
        {query.isError ? (
          <ErrorState
            message="This request could not be loaded."
            action={
              <Button size="sm" onClick={() => query.refetch()}>
                Retry
              </Button>
            }
          />
        ) : null}
        {request ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={request.status} label={STATUS_LABELS[request.status]} />
              <StatusBadge status={request.priority} label={`${request.priority} priority`} />
            </div>

            {request.rejection_reason ? (
              <p className="rounded-xl bg-error-tint px-3 py-2 text-sm text-error-ink">
                <strong>Rejected:</strong> {request.rejection_reason}
              </p>
            ) : null}
            {request.resolution_note ? (
              <p className="rounded-xl bg-success-tint px-3 py-2 text-sm text-success-ink">
                <strong>Resolution:</strong> {request.resolution_note}
              </p>
            ) : null}

            <dl className="grid grid-cols-2 gap-4">
              <Row label="Boarder">{request.boarder_name}</Row>
              <Row label="Property">{request.property_name}</Row>
              <Row label="Room">{request.room_label ?? '—'}</Row>
              <Row label="Location">{locationLabel(request)}</Row>
              <Row label="Category">{categoryLabel(request)}</Row>
              <Row label="Submitted">{formatDateTime(request.created_at)}</Row>
              <Row label="Updated">{formatDateTime(request.updated_at)}</Row>
              {request.resolved_at ? (
                <Row label="Closed">{formatDateTime(request.resolved_at)}</Row>
              ) : null}
            </dl>

            <section>
              <h3 className="text-sm font-semibold text-ink">Description</h3>
              <p className="mt-1 whitespace-pre-wrap text-sm text-ink">{request.description}</p>
              <PhotoGrid photos={request.photos} />
            </section>

            <section>
              <h3 className="text-sm font-semibold text-ink">Status timeline</h3>
              <ol className="mt-2 space-y-2 border-l border-border pl-4">
                {request.history.map(event => (
                  <li key={event.id} className="text-sm">
                    <span className="font-semibold">{STATUS_LABELS[event.to_status]}</span>
                    <span className="text-gray-ink">
                      {' '}
                      by {event.actor_name} · {formatDateTime(event.created_at)}
                    </span>
                    {event.note ? <p className="text-gray-ink">{event.note}</p> : null}
                  </li>
                ))}
              </ol>
            </section>

            <section>
              <h3 className="text-sm font-semibold text-ink">Conversation</h3>
              {request.comments.length === 0 ? (
                <p className="mt-1 text-sm text-gray-ink">No messages yet.</p>
              ) : (
                <ul className="mt-2 space-y-3">
                  {request.comments.map(c => (
                    <li key={c.id} className="rounded-xl bg-subtle px-3 py-2">
                      <p className="text-xs text-gray-ink">
                        <span className="font-semibold text-ink">{c.author_name}</span> ·{' '}
                        {formatDateTime(c.created_at)}
                      </p>
                      <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{c.body}</p>
                      <PhotoGrid photos={c.photos} />
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="mt-3 space-y-2"
                onSubmit={event => {
                  event.preventDefault();
                  if (reply.trim()) comment.mutate();
                }}
              >
                <TextArea
                  aria-label="Write a message"
                  rows={3}
                  placeholder="Write a message"
                  value={reply}
                  onChange={e => setReply(e.target.value)}
                />
                <PhotoPicker
                  files={replyPhotos}
                  onChange={setReplyPhotos}
                  onError={setPhotoError}
                  label="Attach photos"
                />
                {photoError ? <p className="text-xs text-error-ink">{photoError}</p> : null}
                <Button type="submit" size="sm" disabled={!reply.trim() || comment.isPending}>
                  {comment.isPending ? 'Sending…' : 'Send message'}
                </Button>
              </form>
            </section>
          </div>
        ) : null}
      </Drawer>

      <ConfirmDialog
        open={confirmCancel}
        title="Cancel this request?"
        message="Your landlord will see the request as cancelled. This cannot be undone."
        confirmLabel="Cancel request"
        cancelLabel="Keep request"
        busy={cancel.isPending}
        onConfirm={() => cancel.mutate()}
        onCancel={() => setConfirmCancel(false)}
      />

      <Modal
        open={statusTarget !== null}
        title={statusTarget === 'rejected' ? 'Reject request' : 'Resolve request'}
        onClose={() => setStatusTarget(null)}
      >
        <div className="space-y-4">
          <Field
            label={statusTarget === 'rejected' ? 'Reason (required)' : 'Completion note (optional)'}
            htmlFor="mr-status-note"
            error={noteError ?? undefined}
          >
            <TextArea
              id="mr-status-note"
              rows={3}
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setStatusTarget(null)}>
              Back
            </Button>
            <Button
              variant={statusTarget === 'rejected' ? 'danger' : 'primary'}
              disabled={changeStatus.isPending}
              onClick={confirmStatus}
            >
              {statusTarget === 'rejected' ? 'Reject request' : 'Mark resolved'}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
