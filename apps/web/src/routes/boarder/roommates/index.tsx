import { useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card } from '../../../shared/ui/Card';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { Field, SelectInput, TextInput } from '../../../shared/ui/Field';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import { useDebounced } from '../../../shared/hooks/useDebounced';
import { Button, buttonClasses } from '../../../shared/ui/Button';
import {
  AvailabilityBadge,
  CompatibilityPill,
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
  ENVIRONMENT_LABEL,
  GENDER_LABEL,
  OCCUPATION_LABEL,
  SLEEP_LABEL,
  SMOKING_LABEL,
  SOCIAL_LABEL,
  discoverRoommates,
  type DiscoverQuery,
  type RoommateCard,
} from '../../../features/roommates/roommates.api';
import { useAuth } from '../../../features/auth/auth-context';

export const Route = createFileRoute('/boarder/roommates/')({
  component: DiscoverRoommatesPage,
});

const SORT_LABEL = {
  compatibility: 'Best match',
  budget: 'Closest budget',
  move_in: 'Soonest move-in',
  newest: 'Newest',
} as const;

const CHOICE_FILTERS = [
  { key: 'gender', label: 'Gender', options: GENDER_LABEL },
  { key: 'occupation', label: 'Occupation', options: OCCUPATION_LABEL },
  { key: 'sleep', label: 'Sleep schedule', options: SLEEP_LABEL },
  { key: 'cleanliness', label: 'Cleanliness', options: CLEANLINESS_LABEL },
  { key: 'environment', label: 'Noise', options: ENVIRONMENT_LABEL },
  { key: 'social', label: 'Social', options: SOCIAL_LABEL },
  { key: 'smoking', label: 'Smoking', options: SMOKING_LABEL },
] as const;

function DiscoverRoommatesPage() {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const { toasts, push, dismiss } = useToasts();
  const [filters, setFilters] = useState<DiscoverQuery>({ sort: 'compatibility' });
  const [requestTarget, setRequestTarget] = useState<{ id: number; name: string } | null>(null);
  const set = (key: keyof DiscoverQuery, value: string) =>
    setFilters(current => ({ ...current, [key]: value }));

  // Typed fields wait for a pause so each keystroke doesn't refetch; selects apply at once.
  const applied = {
    ...filters,
    city: useDebounced(filters.city),
    budget_min: useDebounced(filters.budget_min),
    budget_max: useDebounced(filters.budget_max),
  };
  const query = useQuery({
    queryKey: ['roommates', 'discover', applied],
    queryFn: () => discoverRoommates(token!, applied),
    enabled: Boolean(token),
    placeholderData: previous => previous,
  });
  const cards = query.data?.data ?? [];
  const stale = query.isPlaceholderData;
  const filtered = Object.entries(filters).some(([key, value]) => key !== 'sort' && value);
  const savedOnly = filters.saved === '1';

  return (
    <div className="space-y-6">
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      <PageHeader
        title="Roommate Finder"
        icon="users"
        subtitle="Boarders who match your budget, schedule and habits. Only people your preferences allow are shown."
      />

      <Card>
        <form
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={event => event.preventDefault()}
          aria-label="Filter roommates"
        >
          <Field label="City" htmlFor="rf-city">
            <TextInput
              id="rf-city"
              value={filters.city ?? ''}
              onChange={event => set('city', event.target.value)}
              placeholder="Any city"
            />
          </Field>
          <Field label="Budget from (₱)" htmlFor="rf-min">
            <TextInput
              id="rf-min"
              type="number"
              min={0}
              inputMode="numeric"
              value={filters.budget_min ?? ''}
              onChange={event => set('budget_min', event.target.value)}
            />
          </Field>
          <Field label="Budget up to (₱)" htmlFor="rf-max">
            <TextInput
              id="rf-max"
              type="number"
              min={0}
              inputMode="numeric"
              value={filters.budget_max ?? ''}
              onChange={event => set('budget_max', event.target.value)}
            />
          </Field>
          <Field label="Moving in by" htmlFor="rf-move">
            <TextInput
              id="rf-move"
              type="date"
              value={filters.move_in_before ?? ''}
              onChange={event => set('move_in_before', event.target.value)}
            />
          </Field>
          {CHOICE_FILTERS.map(filter => (
            <Field key={filter.key} label={filter.label} htmlFor={`rf-${filter.key}`}>
              <SelectInput
                id={`rf-${filter.key}`}
                value={filters[filter.key] ?? ''}
                onChange={event => set(filter.key, event.target.value)}
              >
                <option value="">Any</option>
                {Object.entries(filter.options).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </SelectInput>
            </Field>
          ))}
          <Field label="Sort by" htmlFor="rf-sort">
            <SelectInput
              id="rf-sort"
              value={filters.sort}
              onChange={event => set('sort', event.target.value)}
            >
              {Object.entries(SORT_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectInput>
          </Field>
        </form>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            aria-pressed={savedOnly}
            className={buttonClasses({
              variant: 'outline',
              size: 'sm',
              className: savedOnly ? 'border-primary/50 bg-mint/60' : '',
            })}
            onClick={() => set('saved', savedOnly ? '' : '1')}
          >
            {savedOnly ? 'Showing saved profiles' : 'Saved profiles only'}
          </button>
          {filtered ? (
            <button
              type="button"
              className={buttonClasses({ variant: 'ghost', size: 'sm' })}
              onClick={() => setFilters({ sort: filters.sort })}
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </Card>

      <section aria-labelledby="potential-roommates-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <div>
            <h2 id="potential-roommates-heading" className="text-lg font-semibold text-ink">
              Potential Roommates
            </h2>
            <p className="text-sm text-muted">
              Discover people whose lifestyle, interests, and living preferences match yours.
            </p>
          </div>
          {/* One short announcement per result change, instead of re-reading every card. */}
          <p role="status" className="text-sm tabular-nums text-muted">
            {query.isLoading
              ? ''
              : stale
              ? 'Updating…'
              : query.isSuccess
              ? `${cards.length} ${cards.length === 1 ? 'profile' : 'profiles'}`
              : ''}
          </p>
        </div>

        {query.isLoading ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map(key => (
              <Skeleton key={key} className="h-72 rounded-2xl" />
            ))}
          </div>
        ) : query.isError ? (
          <RoommateQueryError error={query.error} retry={() => void query.refetch()} />
        ) : cards.length === 0 ? (
          <EmptyState
            icon="users"
            title={
              savedOnly
                ? 'No saved profiles match'
                : filtered
                ? 'No roommates found matching your current preferences'
                : 'No available profiles yet'
            }
            description={
              savedOnly
                ? 'Tap the bookmark on a profile card to keep it here, or clear filters to see everyone.'
                : filtered
                ? 'Try adjusting your filters to discover more potential roommates.'
                : "There's no one available to discover right now. Check back later as more tenants join Roommate Finder."
            }
            action={
              filtered ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setFilters({ sort: filters.sort })}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul
            className={`grid gap-4 transition-opacity duration-150 md:grid-cols-2 xl:grid-cols-3 ${
              stale ? 'opacity-60' : ''
            }`}
            aria-busy={stale}
          >
            {cards.map(card => (
              <li key={card.user_id}>
                <RoommateCardView
                  card={card}
                  onConnect={() => setRequestTarget({ id: card.user_id, name: card.display_name })}
                  onSaveError={err =>
                    push({
                      tone: 'error',
                      message: errorMessage(err, 'Could not update saved profile.'),
                    })
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <RequestModal
        open={Boolean(requestTarget)}
        name={requestTarget?.name ?? ''}
        receiverId={requestTarget?.id ?? 0}
        onClose={() => setRequestTarget(null)}
        onSent={() => {
          setRequestTarget(null);
          void queryClient.invalidateQueries({ queryKey: ['roommates'] });
          push({ tone: 'success', message: 'Roommate request sent.' });
        }}
      />
    </div>
  );
}

function linkLabel(card: RoommateCard): string | null {
  if (!card.link) return null;
  if (card.link.status === 'accepted') return 'Connected';
  return card.link.direction === 'outgoing' ? 'Request sent' : 'Wants to connect';
}

const MAX_CARD_INTERESTS = 4;

function RoommateCardView({
  card,
  onConnect,
  onSaveError,
}: {
  card: RoommateCard;
  onConnect: () => void;
  onSaveError: (error: Error) => void;
}) {
  const status = linkLabel(card);
  const visibleInterests = card.interests.slice(0, MAX_CARD_INTERESTS);
  const extraInterests = Math.max(0, card.interests.length - MAX_CARD_INTERESTS);
  const subtitle = [
    card.school_or_workplace || OCCUPATION_LABEL[card.occupation_type],
    card.preferred_city,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card className="flex h-full flex-col gap-3.5">
      <div className="flex items-start gap-3">
        <RoommatePhoto name={card.display_name} url={card.photo_url} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            {/* Truncate the name only, so a long name never hides the age. */}
            <h3 className="flex min-w-0 text-base font-semibold text-ink" title={card.display_name}>
              <span className="truncate">{card.display_name}</span>
              {card.age !== null ? <span className="shrink-0">, {card.age}</span> : null}
            </h3>
            <SaveProfileButton userId={card.user_id} saved={card.saved} onError={onSaveError} />
          </div>
          <p className="truncate text-sm text-muted" title={subtitle}>
            {subtitle}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <CompatibilityPill score={card.compatibility} />
            <AvailabilityBadge status={card.availability_status} />
          </div>
        </div>
      </div>

      {card.about_excerpt ? (
        <p className="line-clamp-2 text-sm text-gray-ink">{card.about_excerpt}</p>
      ) : null}

      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted">Budget</dt>
          <dd className="font-medium text-ink">{budgetRange(card.budget_min, card.budget_max)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Move-in</dt>
          <dd className="font-medium text-ink">{formatDay(card.move_in_date)}</dd>
        </div>
      </dl>

      <TraitChips profile={card} />

      {visibleInterests.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Interests">
          {visibleInterests.map(interest => (
            <li
              key={interest}
              className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs text-muted"
            >
              {interest}
            </li>
          ))}
          {extraInterests > 0 ? (
            <li className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-muted">
              +{extraInterests} more
            </li>
          ) : null}
        </ul>
      ) : null}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
        {status ? (
          <span className="text-xs font-medium text-muted">{status}</span>
        ) : (
          <Button size="sm" onClick={onConnect}>
            Connect
          </Button>
        )}
        <Link
          to="/boarder/roommates/$userId"
          params={{ userId: String(card.user_id) }}
          className={buttonClasses({ variant: 'outline', size: 'sm' })}
        >
          View full profile
        </Link>
      </div>
    </Card>
  );
}
