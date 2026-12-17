import { useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiRequestError } from '../../../shared/api/http';
import {
  AVAILABILITY_LABEL,
  CLEANLINESS_LABEL,
  ENVIRONMENT_LABEL,
  SLEEP_LABEL,
  SMOKING_LABEL,
  SOCIAL_LABEL,
  compatibilityBand,
  sendRoommateRequest,
  setRoommateSaved,
  type Availability,
  type RoommateCard,
} from '../roommates.api';
import { formatPeso } from '../../payments/payments';
import { Button, buttonClasses } from '../../../shared/ui/Button';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Field, TextArea } from '../../../shared/ui/Field';
import { Icon } from '../../../shared/ui/Icon';
import { Modal } from '../../../shared/ui/Modal';
import { useAuth } from '../../auth/auth-context';

export const PROFILE_PATH = '/boarder/roommates/profile';

/** Profile photo, or initials when the boarder hid it / has none. */
export function RoommatePhoto({
  name,
  url,
  size = 56,
}: {
  name: string;
  url: string | null;
  size?: number;
}) {
  if (url) {
    return (
      <img
        src={url}
        alt=""
        width={size}
        height={size}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-mint font-semibold text-primary"
      style={{ width: size, height: size, fontSize: size / 2.6 }}
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

export function CompatibilityPill({ score }: { score: number }) {
  const band = compatibilityBand(score);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${band.tone}`}
      title={band.label}
    >
      <span className="tabular-nums">{score}%</span>
      <span className="font-medium">{band.label}</span>
    </span>
  );
}

export function AvailabilityBadge({ status }: { status: Availability }) {
  const tone =
    status === 'not_looking'
      ? 'bg-cream text-muted'
      : status === 'currently_boarding'
      ? 'bg-info-tint text-info-ink'
      : 'bg-mint/60 text-primary';

  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>
      {AVAILABILITY_LABEL[status]}
    </span>
  );
}

export function TraitChips({ profile }: { profile: RoommateCard }) {
  const traits = [
    SLEEP_LABEL[profile.sleep_schedule],
    CLEANLINESS_LABEL[profile.cleanliness],
    profile.smoking !== 'prefer_not_to_say' ? SMOKING_LABEL[profile.smoking] : null,
    `${ENVIRONMENT_LABEL[profile.environment]} space`,
    SOCIAL_LABEL[profile.social],
  ].filter((trait): trait is string => Boolean(trait));

  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Lifestyle">
      {traits.map(trait => (
        <li key={trait} className="rounded-full bg-cream px-2.5 py-1 text-xs text-gray-ink">
          {trait}
        </li>
      ))}
    </ul>
  );
}

export function SaveProfileButton({
  userId,
  saved,
  showLabel = false,
  onError,
}: {
  userId: number;
  saved: boolean;
  showLabel?: boolean;
  onError?: (error: Error) => void;
}) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const toggle = useMutation({
    mutationFn: () => setRoommateSaved(token!, userId, !saved),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['roommates'] }),
    onError: (error: Error) => onError?.(error),
  });

  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? 'Remove saved profile' : 'Save profile'}
      title={saved ? 'Saved' : 'Save profile'}
      disabled={toggle.isPending}
      onClick={() => toggle.mutate()}
      className={buttonClasses({
        variant: 'outline',
        size: 'sm',
        className: `${showLabel ? 'gap-1.5' : 'px-2.5'} ${saved ? 'border-primary/50 bg-mint/60' : ''}`,
      })}
    >
      <Icon name="bookmark" size={16} className={saved ? 'text-primary' : 'text-muted'} />
      {showLabel ? <span>{saved ? 'Saved' : 'Save'}</span> : null}
    </button>
  );
}

export function RequestModal({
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

export function budgetRange(min: number, max: number): string {
  return `${formatPeso(min)} – ${formatPeso(max)}`;
}

export function formatDay(value: string): string {
  const date = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value.replace(' ', 'T') + 'Z'
  );
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * The API answers 409/403 with a `code` when the viewer's own profile blocks the
 * page (none yet, deactivated, hidden after a report). Those get a call to
 * action instead of a red error.
 */
export function RoommateQueryError({ error, retry }: { error: unknown; retry: () => void }) {
  const code =
    error instanceof ApiRequestError ? (error.body as { code?: string } | null)?.code : undefined;
  const cta = (label: string) => (
    <Link to={PROFILE_PATH} className={buttonClasses()}>
      {label}
    </Link>
  );

  if (code === 'profile_required') {
    return (
      <EmptyState
        icon="users"
        title="Create your roommate profile"
        description="Tell other boarders about your budget, schedule and habits so we can find people you would live well with."
        action={cta('Create profile')}
      />
    );
  }
  if (code === 'profile_inactive') {
    return (
      <EmptyState
        icon="users"
        title="Your roommate profile is deactivated"
        description="Reactivate it to browse roommates and send requests."
        action={cta('Manage profile')}
      />
    );
  }
  if (code === 'profile_hidden') {
    return (
      <ErrorState
        message="Your roommate profile is hidden"
        hint="An admin hid it after reviewing a report. Contact support if you think this is a mistake."
      />
    );
  }

  return (
    <ErrorState
      message={error instanceof Error ? error.message : 'Something went wrong.'}
      action={
        <button
          type="button"
          className={buttonClasses({ variant: 'outline', size: 'sm' })}
          onClick={retry}
        >
          Try again
        </button>
      }
    />
  );
}

export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-ink">{children}</dd>
    </div>
  );
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
