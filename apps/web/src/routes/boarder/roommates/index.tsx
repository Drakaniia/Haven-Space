import { useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../shared/ui/Card';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { Field, SelectInput, TextInput } from '../../../shared/ui/Field';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { buttonClasses } from '../../../shared/ui/Button';
import {
  CompatibilityPill,
  RoommatePhoto,
  RoommateQueryError,
  TraitChips,
  budgetRange,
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
  const [filters, setFilters] = useState<DiscoverQuery>({ sort: 'compatibility' });
  const set = (key: keyof DiscoverQuery, value: string) =>
    setFilters(current => ({ ...current, [key]: value }));

  const query = useQuery({
    queryKey: ['roommates', 'discover', filters],
    queryFn: () => discoverRoommates(token!, filters),
    enabled: Boolean(token),
    placeholderData: previous => previous,
  });
  const cards = query.data?.data ?? [];
  const filtered = Object.entries(filters).some(([key, value]) => key !== 'sort' && value);

  return (
    <div className="space-y-6">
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
        {filtered ? (
          <button
            type="button"
            className={buttonClasses({ variant: 'ghost', size: 'sm', className: 'mt-3' })}
            onClick={() => setFilters({ sort: filters.sort })}
          >
            Clear filters
          </button>
        ) : null}
      </Card>

      {query.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map(key => (
            <Skeleton key={key} className="h-64 rounded-2xl" />
          ))}
        </div>
      ) : query.isError ? (
        <RoommateQueryError error={query.error} retry={() => void query.refetch()} />
      ) : cards.length === 0 ? (
        <EmptyState
          icon="users"
          title={filtered ? 'No roommates match these filters' : 'No matching roommates yet'}
          description={
            filtered
              ? 'Try widening your budget or clearing a filter.'
              : 'New boarders join every week. Check back soon, or loosen your preferences in your profile.'
          }
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-live="polite">
          {cards.map(card => (
            <li key={card.user_id}>
              <RoommateCardView card={card} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function linkLabel(card: RoommateCard): string | null {
  if (!card.link) return null;
  if (card.link.status === 'accepted') return 'Connected';
  return card.link.direction === 'outgoing' ? 'Request sent' : 'Wants to connect';
}

function RoommateCardView({ card }: { card: RoommateCard }) {
  const status = linkLabel(card);

  return (
    <Card className="flex h-full flex-col gap-4">
      <div className="flex items-start gap-3">
        <RoommatePhoto name={card.display_name} url={card.photo_url} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-ink">
            {card.display_name}, {card.age}
          </h2>
          <p className="truncate text-sm text-muted">
            {OCCUPATION_LABEL[card.occupation_type]} · {card.preferred_city}
          </p>
          <div className="mt-2">
            <CompatibilityPill score={card.compatibility} />
          </div>
        </div>
      </div>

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

      {card.reasons.length > 0 ? (
        <ul className="space-y-1 text-sm text-gray-ink">
          {card.reasons.slice(0, 3).map(reason => (
            <li key={reason} className="flex gap-2">
              <span aria-hidden className="text-success-ink">
                ✓
              </span>
              {reason}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-auto flex items-center justify-between gap-3 pt-2">
        {status ? <span className="text-xs font-medium text-muted">{status}</span> : <span />}
        <Link
          to="/boarder/roommates/$userId"
          params={{ userId: String(card.user_id) }}
          className={buttonClasses({ variant: 'outline', size: 'sm' })}
        >
          View profile
        </Link>
      </div>
    </Card>
  );
}
