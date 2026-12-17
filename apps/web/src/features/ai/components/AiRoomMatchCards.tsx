import { Link } from '@tanstack/react-router';
import type { AiRoomMatches } from '@haven-space/contracts/ai';
import type { PublicProperty } from '@haven-space/contracts/listings';
import { Icon } from '../../../shared/ui/Icon';
import {
  LISTING_PLACEHOLDER_IMAGE,
  openRoomsLabel,
  pesos,
} from '../../rooms/components/ListingCard';

/**
 * Compact previews of the listings Haven AI matched, under its reply. Each opens the listing;
 * "See all" opens Find a Room with the same filters when there are more exact matches.
 */
export function AiRoomMatchCards({ matches }: { matches: AiRoomMatches }) {
  if (matches.properties.length === 0) return null;

  const exact = matches.type === 'exact';
  const heading = exact ? 'Matching rooms' : 'Closest matches';
  const hasMore = exact && matches.total > matches.properties.length;

  return (
    <section aria-label={heading} className="mt-4">
      <p className="text-xs font-semibold text-gray-ink">{heading}</p>
      {exact ? null : (
        <p className="mt-0.5 text-xs text-muted">
          Nothing met every filter, so these are the nearest options.
        </p>
      )}
      <ul className="mt-2 grid gap-3 sm:grid-cols-3">
        {matches.properties.map(property => (
          <li key={property.id}>
            <MatchCard property={property} />
          </li>
        ))}
      </ul>
      {hasMore ? (
        <Link
          to="/find-a-room"
          search={matches.search}
          className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
        >
          See all {matches.total.toLocaleString()} matches
          <Icon name="chevronRight" size={16} />
        </Link>
      ) : null}
    </section>
  );
}

function MatchCard({ property }: { property: PublicProperty }) {
  const place = [property.city, property.province].filter(Boolean).join(', ');
  return (
    <Link
      to="/rooms/$id"
      params={{ id: String(property.id) }}
      className="grid h-full grid-cols-[6rem_1fr] overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-card transition-[border-color] duration-150 hover:border-border-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:grid-cols-1"
    >
      <img
        src={property.image || LISTING_PLACEHOLDER_IMAGE}
        alt=""
        loading="lazy"
        className="h-full w-full bg-subtle object-cover sm:aspect-[4/3] sm:h-auto"
        onError={e => {
          e.currentTarget.src = LISTING_PLACEHOLDER_IMAGE;
        }}
      />
      <div className="flex min-w-0 flex-col p-3">
        <p className="line-clamp-1 font-semibold text-ink">{property.title}</p>
        <p className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-gray-ink">
          <Icon name="location" size={13} className="shrink-0 text-primary" />
          <span className="truncate">{place || property.address || 'Location on request'}</span>
        </p>
        <p className="mt-auto flex items-baseline gap-1 pt-2">
          <span className="tabular font-display text-lg font-medium leading-none text-clay">
            {pesos(property.price)}
          </span>
          <span className="text-xs text-gray-ink">/ month</span>
        </p>
        <p className="mt-1 text-xs text-gray-ink">
          {openRoomsLabel(property.availableRooms, property.totalRooms)}
        </p>
      </div>
    </Link>
  );
}
