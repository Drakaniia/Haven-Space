import type { UseQueryResult } from '@tanstack/react-query';
import type { PublicListingsResponse } from '@haven-space/contracts/listings';
import { Button } from '../../../shared/ui/Button';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import {
  ListingCard,
  ListingCardSkeleton,
  ListingRowCard,
  ListingRowCardSkeleton,
} from './ListingCard';

export function FindARoomResultsList({
  query,
  view,
  properties,
  hasActiveFilters,
  resetFilters,
  updating,
  detailTo,
  activeId,
  setActiveId,
}: {
  query: UseQueryResult<PublicListingsResponse>;
  view: 'map' | 'grid';
  properties: PublicListingsResponse['data']['properties'];
  hasActiveFilters: boolean;
  resetFilters: () => void;
  updating: boolean;
  detailTo: string;
  activeId: number | null;
  setActiveId: (id: number | null) => void;
}) {
  return query.isPending ? (
    view === 'map' ? (
      <ul aria-label="Loading rooms" className="flex flex-col gap-4">
        {Array.from({ length: 4 }, (_, index) => (
          <ListingRowCardSkeleton key={index} />
        ))}
      </ul>
    ) : (
      <ul
        aria-label="Loading rooms"
        className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
      >
        {Array.from({ length: 6 }, (_, index) => (
          <ListingCardSkeleton key={index} />
        ))}
      </ul>
    )
  ) : query.error ? (
    <ErrorState
      message="We couldn't load rooms right now."
      hint={query.error.message}
      action={
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          Try again
        </Button>
      }
    />
  ) : properties.length === 0 ? (
    hasActiveFilters ? (
      <EmptyState
        icon="search"
        title="No rooms match these filters"
        description="Try a wider price range, fewer amenities or a different area."
        action={
          <Button variant="outline" onClick={resetFilters}>
            Clear filters
          </Button>
        }
      />
    ) : (
      <EmptyState
        icon="buildingOffice"
        title="No rooms listed yet"
        description="New boarding houses appear here as soon as landlords publish them."
      />
    )
  ) : view === 'map' ? (
    <ul
      aria-busy={updating}
      className={`flex flex-col gap-4 transition-opacity duration-200 ${
        updating ? 'opacity-60' : ''
      }`}
    >
      {properties.map(property => (
        <ListingRowCard
          key={property.id}
          property={property}
          detailTo={detailTo}
          active={activeId === property.id}
          onActivate={setActiveId}
        />
      ))}
    </ul>
  ) : (
    <ul
      aria-busy={updating}
      className={`grid grid-cols-1 gap-6 transition-opacity duration-200 sm:grid-cols-2 lg:grid-cols-3 ${
        updating ? 'opacity-60' : ''
      }`}
    >
      {properties.map(property => (
        <ListingCard key={property.id} property={property} detailTo={detailTo} />
      ))}
    </ul>
  );
}
