import { useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { Field, SelectInput, TextArea } from '../../../shared/ui/Field';
import { Modal } from '../../../shared/ui/Modal';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import {
  CompatibilityPill,
  DetailRow,
  RoommatePhoto,
  RoommateQueryError,
  TraitChips,
  budgetRange,
  errorMessage,
  formatDay,
} from '../../../features/roommates/components/RoommateBits';
import {
  GENDER_LABEL,
  OCCUPATION_LABEL,
  REPORT_REASON_LABEL,
  ROOMMATE_GENDER_LABEL,
  ROOM_TYPE_LABEL,
  blockRoommate,
  getRoommateProfile,
  reportRoommate,
  respondRoommateRequest,
  sendRoommateRequest,
  type ReportReason,
  type RoommateDetail,
} from '../../../features/roommates/roommates.api';
import { useAuth } from '../../../features/auth/auth-context';

export const Route = createFileRoute('/boarder/roommates/$userId')({
  component: RoommateDetailPage,
});

function RoommateDetailPage() {
  const { userId } = Route.useParams();
  const { token } = useAuth();
  const query = useQuery({
    queryKey: ['roommates', 'profile', Number(userId)],
    queryFn: () => getRoommateProfile(token!, Number(userId)),
    enabled: Boolean(token),
    retry: false,
  });

  return (
    <div className="space-y-6">
      <Link to="/boarder/roommates" className="text-sm font-medium text-primary hover:underline">
        ← Back to Roommate Finder
      </Link>
      {query.isLoading ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : query.isError || !query.data ? (
        <RoommateQueryError error={query.error} retry={() => void query.refetch()} />
      ) : (
        <ProfileView profile={query.data.data} />
      )}
    </div>
  );
}

function ProfileView({ profile }: { profile: RoommateDetail }) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { toasts, push, dismiss } = useToasts();
  const [requestOpen, setRequestOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['roommates'] });
  const fail = (fallback: string) => (error: Error) =>
    push({ tone: 'error', message: errorMessage(error, fallback) });

  const respond = useMutation({
    mutationFn: (action: 'accept' | 'reject' | 'cancel') =>
      respondRoommateRequest(token!, profile.link!.id, action),
    onSuccess: (_data, action) => {
      refresh();
      push({
        tone: 'success',
        message:
          action === 'accept'
            ? 'You are now roommates.'
            : action === 'cancel'
            ? 'Request withdrawn.'
            : 'Request declined.',
      });
    },
    onError: fail('Could not update the request.'),
  });

  const block = useMutation({
    mutationFn: () => blockRoommate(token!, profile.user_id),
    onSuccess: () => {
      refresh();
      void navigate({ to: '/boarder/roommates' });
    },
    onError: fail('Could not block this boarder.'),
  });

  const link = profile.link;
  const details: [string, string][] = [
    ['Gender', GENDER_LABEL[profile.gender]],
    ['Occupation', OCCUPATION_LABEL[profile.occupation_type]],
    ['School / workplace', profile.school_or_workplace || '—'],
    ['Preferred area', profile.preferred_city],
    ['Budget', budgetRange(profile.budget_min, profile.budget_max)],
    ['Move-in', formatDay(profile.move_in_date)],
    ['Room type', ROOM_TYPE_LABEL[profile.preferred_room_type]],
    ['Roommate gender', ROOMMATE_GENDER_LABEL[profile.preferred_roommate_gender]],
    ['Roommates wanted', String(profile.max_roommates)],
  ];

  return (
    <>
      <ToastStack toasts={toasts} onDismiss={dismiss} />

      <Card className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <RoommatePhoto name={profile.display_name} url={profile.photo_url} size={88} />
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h1 className="text-2xl font-semibold text-ink">
              {profile.display_name}, {profile.age}
            </h1>
            <p className="text-sm text-muted">
              {OCCUPATION_LABEL[profile.occupation_type]} · {profile.preferred_city}
            </p>
          </div>
          <CompatibilityPill score={profile.compatibility} />
          <TraitChips profile={profile} />
        </div>
        <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end">
          {!link ? (
            <Button onClick={() => setRequestOpen(true)}>Send roommate request</Button>
          ) : link.status === 'accepted' ? (
            <Link to="/boarder/roommates/connections" className={buttonClasses()}>
              View in My Roommates
            </Link>
          ) : link.direction === 'incoming' ? (
            <>
              <Button disabled={respond.isPending} onClick={() => respond.mutate('accept')}>
                Accept request
              </Button>
              <Button
                variant="outline"
                disabled={respond.isPending}
                onClick={() => respond.mutate('reject')}
              >
                Decline
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              disabled={respond.isPending}
              onClick={() => respond.mutate('cancel')}
            >
              Withdraw request
            </Button>
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-base font-semibold text-ink">Why you match</h2>
          {profile.reasons.length ? (
            <ul className="space-y-1.5 text-sm text-gray-ink">
              {profile.reasons.map(reason => (
                <li key={reason} className="flex gap-2">
                  <span aria-hidden className="text-success-ink">
                    ✓
                  </span>
                  {reason}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No strong overlaps yet.</p>
          )}
          {profile.differences.length ? (
            <>
              <h3 className="mb-2 mt-5 text-sm font-semibold text-ink">Worth talking about</h3>
              <ul className="space-y-1.5 text-sm text-gray-ink">
                {profile.differences.map(difference => (
                  <li key={difference} className="flex gap-2">
                    <span aria-hidden className="text-warning-ink">
                      •
                    </span>
                    {difference}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </Card>

        <Card>
          <h2 className="mb-3 text-base font-semibold text-ink">Details</h2>
          <dl className="grid grid-cols-2 gap-4">
            {details.map(([label, value]) => (
              <DetailRow key={label} label={label}>
                {value}
              </DetailRow>
            ))}
          </dl>
        </Card>
      </div>

      {profile.about_me || profile.other_habits ? (
        <Card className="space-y-4">
          {profile.about_me ? (
            <div>
              <h2 className="mb-1 text-base font-semibold text-ink">About</h2>
              <p className="whitespace-pre-line text-sm text-gray-ink">{profile.about_me}</p>
            </div>
          ) : null}
          {profile.other_habits ? (
            <div>
              <h2 className="mb-1 text-base font-semibold text-ink">Other habits</h2>
              <p className="whitespace-pre-line text-sm text-gray-ink">{profile.other_habits}</p>
            </div>
          ) : null}
        </Card>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => setReportOpen(true)}>
          Report
        </Button>
        <Button variant="dangerGhost" size="sm" onClick={() => setConfirmBlock(true)}>
          Block
        </Button>
      </div>

      <RequestModal
        open={requestOpen}
        name={profile.display_name}
        receiverId={profile.user_id}
        onClose={() => setRequestOpen(false)}
        onSent={() => {
          setRequestOpen(false);
          refresh();
          push({ tone: 'success', message: 'Roommate request sent.' });
        }}
      />
      <ReportModal
        open={reportOpen}
        userId={profile.user_id}
        onClose={() => setReportOpen(false)}
        onSent={() => {
          setReportOpen(false);
          push({ tone: 'success', message: 'Thanks — an admin will review this report.' });
        }}
      />
      <ConfirmDialog
        open={confirmBlock}
        title={`Block ${profile.display_name}?`}
        message="You will stop seeing each other in Roommate Finder. Pending requests are withdrawn and any roommate connection ends. You can unblock them from your profile."
        confirmLabel="Block"
        busy={block.isPending}
        onConfirm={() => block.mutate()}
        onCancel={() => setConfirmBlock(false)}
      />
    </>
  );
}

function RequestModal({
  open,
  name,
  receiverId,
  onClose,
  onSent,
}: {
  open: boolean;
  name: string;
  receiverId: number;
  onClose: () => void;
  onSent: () => void;
}) {
  const { token } = useAuth();
  const [message, setMessage] = useState('');
  const send = useMutation({
    mutationFn: () => sendRoommateRequest(token!, receiverId, message.trim()),
    onSuccess: () => {
      setMessage('');
      onSent();
    },
  });

  return (
    <Modal open={open} onClose={onClose} title={`Send ${name} a roommate request`}>
      <form
        className="space-y-4"
        onSubmit={event => {
          event.preventDefault();
          send.mutate();
        }}
      >
        <Field
          label="Message (optional)"
          htmlFor="rr-message"
          error={send.isError ? errorMessage(send.error, 'Could not send.') : null}
        >
          <TextArea
            id="rr-message"
            rows={4}
            maxLength={500}
            placeholder="Say hi and share what you're looking for."
            value={message}
            onChange={event => setMessage(event.target.value)}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={send.isPending}>
            {send.isPending ? 'Sending…' : 'Send request'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ReportModal({
  open,
  userId,
  onClose,
  onSent,
}: {
  open: boolean;
  userId: number;
  onClose: () => void;
  onSent: () => void;
}) {
  const { token } = useAuth();
  const [reason, setReason] = useState<ReportReason>('fake_profile');
  const [details, setDetails] = useState('');
  const report = useMutation({
    mutationFn: () => reportRoommate(token!, userId, reason, details.trim()),
    onSuccess: () => {
      setDetails('');
      onSent();
    },
  });

  return (
    <Modal open={open} onClose={onClose} title="Report this profile">
      <form
        className="space-y-4"
        onSubmit={event => {
          event.preventDefault();
          report.mutate();
        }}
      >
        <Field label="Reason" htmlFor="rr-reason">
          <SelectInput
            id="rr-reason"
            value={reason}
            onChange={event => setReason(event.target.value as ReportReason)}
          >
            {(Object.entries(REPORT_REASON_LABEL) as [ReportReason, string][]).map(
              ([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              )
            )}
          </SelectInput>
        </Field>
        <Field
          label={reason === 'other' ? 'What happened?' : 'What happened? (optional)'}
          htmlFor="rr-details"
          error={report.isError ? errorMessage(report.error, 'Could not send the report.') : null}
        >
          <TextArea
            id="rr-details"
            rows={4}
            maxLength={1000}
            value={details}
            onChange={event => setDetails(event.target.value)}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" disabled={report.isPending}>
            {report.isPending ? 'Sending…' : 'Send report'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
