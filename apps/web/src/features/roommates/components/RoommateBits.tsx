import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ApiRequestError } from '../../../shared/api/http';
import {
  CLEANLINESS_LABEL,
  ENVIRONMENT_LABEL,
  SLEEP_LABEL,
  SMOKING_LABEL,
  SOCIAL_LABEL,
  compatibilityBand,
  type RoommateCard,
} from '../roommates.api';
import { formatPeso } from '../../payments/payments';
import { buttonClasses } from '../../../shared/ui/Button';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';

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

export function TraitChips({ profile }: { profile: RoommateCard }) {
  const traits = [
    SLEEP_LABEL[profile.sleep_schedule],
    CLEANLINESS_LABEL[profile.cleanliness],
    SMOKING_LABEL[profile.smoking],
    `${ENVIRONMENT_LABEL[profile.environment]} space`,
    SOCIAL_LABEL[profile.social],
  ];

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
