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
  AvailabilityBadge,
  CompatibilityPill,
  DetailRow,
  RequestModal,
  RoommatePhoto,
  RoommateQueryError,
  SaveProfileButton,
  TraitChips,
  budgetRange,
  errorMessage,
  formatDay,
} from '../../../features/roommates/components/RoommateBits';
import {
  CLEANLINESS_LABEL,
  COOKING_LABEL,
  DRINKING_LABEL,
  ENVIRONMENT_LABEL,
  GENDER_LABEL,
  OCCUPATION_LABEL,
  PETS_LABEL,
  REPORT_REASON_LABEL,
  ROOMMATE_GENDER_LABEL,
  ROOM_TYPE_LABEL,
  SLEEP_LABEL,
  SMOKING_LABEL,
  SOCIAL_LABEL,
  VISITORS_LABEL,
  blockRoommate,
  getRoommateProfile,
  reportRoommate,
  respondRoommateRequest,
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
  const sharedSet = new Set(profile.shared_interests.map(i => i.toLowerCase()));
  const lifestyleRows: [string, string][] = [
    ['Sleeping schedule', SLEEP_LABEL[profile.sleep_schedule]],
    ['Cleanliness', CLEANLINESS_LABEL[profile.cleanliness]],
    ['Noise preference', ENVIRONMENT_LABEL[profile.environment]],
    ['Social style', SOCIAL_LABEL[profile.social]],
    ...(profile.smoking !== 'prefer_not_to_say'
      ? ([['Smoking', SMOKING_LABEL[profile.smoking]]] as [string, string][])
      : []),
    ...(profile.drinking && profile.drinking !== 'prefer_not_to_say'
      ? ([['Drinking', DRINKING_LABEL[profile.drinking]]] as [string, string][])
      : []),
    ...(profile.visitors
      ? ([['Visitors', VISITORS_LABEL[profile.visitors]]] as [string, string][])
      : []),
    ...(profile.pets ? ([['Pets', PETS_LABEL[profile.pets]]] as [string, string][]) : []),
    ...(profile.cooking
      ? ([['Cooking', COOKING_LABEL[profile.cooking]]] as [string, string][])
      : []),
  ];

  const preferenceRows: [string, string][] = [
    ['Preferred gender', ROOMMATE_GENDER_LABEL[profile.preferred_roommate_gender]],
    ...(profile.preferred_sleep_schedule
      ? ([['Preferred sleep', SLEEP_LABEL[profile.preferred_sleep_schedule]]] as [string, string][])
      : []),
    ...(profile.preferred_cleanliness
      ? ([['Preferred cleanliness', CLEANLINESS_LABEL[profile.preferred_cleanliness]]] as [
          string,
          string
        ][])
      : []),
    ...(profile.preferred_environment
      ? ([['Preferred noise', ENVIRONMENT_LABEL[profile.preferred_environment]]] as [
          string,
          string
        ][])
      : []),
    ...(profile.smoking_strict
      ? ([['Smoking preference', 'Non-smokers only']] as [string, string][])
      : []),
    ['Budget range', budgetRange(profile.budget_min, profile.budget_max)],
    ['Preferred location', profile.preferred_city],
    ['Expected move-in', formatDay(profile.move_in_date)],
    ['Room type', ROOM_TYPE_LABEL[profile.preferred_room_type]],
    ['Roommates wanted', String(profile.max_roommates)],
  ];

  const personalRows: [string, string][] = [
    ...(profile.gender ? ([['Gender', GENDER_LABEL[profile.gender]]] as [string, string][]) : []),
    ['Occupation', OCCUPATION_LABEL[profile.occupation_type]],
    ...(profile.school_or_workplace
      ? ([['School / workplace', profile.school_or_workplace]] as [string, string][])
      : []),
    ['City', profile.preferred_city],
  ];

  return (
    <>
      <ToastStack toasts={toasts} onDismiss={dismiss} />

      <Card className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <RoommatePhoto name={profile.display_name} url={profile.photo_url} size={88} />
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h1 className="text-2xl font-semibold text-ink">
              {profile.display_name}
              {profile.age !== null ? `, ${profile.age}` : ''}
            </h1>
            <p className="text-sm text-muted">
              {profile.school_or_workplace || OCCUPATION_LABEL[profile.occupation_type]} ·{' '}
              {profile.preferred_city}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CompatibilityPill score={profile.compatibility} />
            <AvailabilityBadge status={profile.availability_status} />
          </div>
          <TraitChips profile={profile} />
        </div>
        <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end">
          <SaveProfileButton
            userId={profile.user_id}
            saved={profile.saved}
            showLabel
            onError={fail('Could not update saved profile.')}
          />
          {!link ? (
            profile.availability_status !== 'not_looking' ? (
              <Button onClick={() => setRequestOpen(true)}>Send roommate request</Button>
            ) : (
              <p className="text-sm text-muted">Not taking roommate requests right now.</p>
            )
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

      {profile.about_me ? (
        <Card>
          <h2 className="mb-2 text-base font-semibold text-ink">About me</h2>
          <p className="whitespace-pre-line text-sm text-gray-ink">{profile.about_me}</p>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-base font-semibold text-ink">Compatibility breakdown</h2>
          {profile.breakdown.length > 0 ? (
            <dl className="divide-y divide-border">
              {profile.breakdown.map(item => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <dt className="text-muted">{item.label}</dt>
                  <dd className="font-medium text-ink">{item.verdict}</dd>
                </div>
              ))}
              {profile.shared_interests.length > 0 ? (
                <div className="flex items-center justify-between gap-3 py-2 text-sm">
                  <dt className="text-muted">Shared interests</dt>
                  <dd className="font-medium text-primary">{profile.shared_interests.length}</dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <p className="text-sm text-muted">Not enough shared criteria to compare yet.</p>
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
          <h2 className="mb-3 text-base font-semibold text-ink">Personal details</h2>
          <dl className="grid grid-cols-2 gap-4">
            {personalRows.map(([label, value]) => (
              <DetailRow key={label} label={label}>
                {value}
              </DetailRow>
            ))}
          </dl>
          <h2 className="mb-3 mt-6 text-base font-semibold text-ink">Roommate preferences</h2>
          <dl className="grid grid-cols-2 gap-4">
            {preferenceRows.map(([label, value]) => (
              <DetailRow key={label} label={label}>
                {value}
              </DetailRow>
            ))}
          </dl>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-base font-semibold text-ink">Lifestyle and habits</h2>
          <dl className="grid grid-cols-2 gap-4">
            {lifestyleRows.map(([label, value]) => (
              <DetailRow key={label} label={label}>
                {value}
              </DetailRow>
            ))}
          </dl>
          {profile.other_habits ? (
            <div className="mt-4 border-t border-border pt-4">
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
                Other habits
              </h3>
              <p className="whitespace-pre-line text-sm text-gray-ink">{profile.other_habits}</p>
            </div>
          ) : null}
        </Card>

        <Card>
          <h2 className="mb-3 text-base font-semibold text-ink">Interests and hobbies</h2>
          {profile.interests.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {profile.interests.map(interest => {
                const isShared = sharedSet.has(interest.toLowerCase());
                return (
                  <li
                    key={interest}
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      isShared
                        ? 'bg-mint text-primary'
                        : 'border border-border bg-cream text-gray-ink'
                    }`}
                  >
                    {interest}
                    {isShared ? ' · Shared' : ''}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">No interests shared yet.</p>
          )}
        </Card>
      </div>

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
