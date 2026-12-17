import type { AiRoomMatches, AiRoomSearch } from '@haven-space/contracts/ai';

import type { Database } from '../../../db';
import {
  listPublicListings,
  type PublicListingFilters,
} from '../../listings/repositories/listings';
import { formatPublicProperty } from '../../listings/routes/shared';
import { formatRoomContext } from './room-context';
import { AMENITY_PATTERNS, type RoomQuery } from './room-query';

/** Preview cards shown under one reply. */
const MAX_CARDS = 3;

function hasPrice(query: RoomQuery): boolean {
  return query.priceMin !== null || query.priceMax !== null;
}

/**
 * Listings for a parsed room question. When nothing meets every criterion, criteria are relaxed
 * one at a time (amenities, then location, then price) and the result is marked `closest`.
 * Returns null only when there is no browsable listing at all.
 */
export async function findRoomMatches(
  db: Database,
  query: RoomQuery
): Promise<AiRoomMatches | null> {
  const sortBy = query.sortBy ?? (hasPrice(query) ? 'price-low' : 'newest');
  const exact: PublicListingFilters = {
    search: query.location ?? '',
    priceMin: query.priceMin,
    priceMax: query.priceMax,
    sortBy,
    limit: MAX_CARDS,
    offset: 0,
    amenities: query.amenities.map(label => AMENITY_PATTERNS[label] ?? []),
  };
  // Without the price filter, the listings nearest the budget come first.
  const nearestPriceSort =
    query.priceMax !== null ? 'price-low' : query.priceMin !== null ? 'price-high' : sortBy;

  const attempts: PublicListingFilters[] = [
    exact,
    { ...exact, amenities: [] },
    { ...exact, amenities: [], search: '' },
    {
      ...exact,
      amenities: [],
      search: '',
      priceMin: null,
      priceMax: null,
      sortBy: nearestPriceSort,
    },
  ];

  const tried = new Set<string>();
  for (const [index, filters] of attempts.entries()) {
    const key = JSON.stringify(filters);
    if (tried.has(key)) continue;
    tried.add(key);

    const result = await listPublicListings(db, filters);
    if (result.properties.length === 0) continue;

    return {
      type: index === 0 ? 'exact' : 'closest',
      total: result.totalCount,
      search: roomSearch(query, sortBy),
      properties: result.properties.map(property =>
        formatPublicProperty(
          property,
          result.amenities.get(Number(property.id)) ?? [],
          result.propertyPhotos.get(Number(property.id)) ?? [],
          result.rooms.get(Number(property.id)) ?? [],
          result.roomPhotos
        )
      ),
    };
  }
  return null;
}

/** The request as Find a Room filters, for the "See all" link. */
function roomSearch(query: RoomQuery, sortBy: string): AiRoomSearch {
  return {
    ...(query.location ? { search: query.location } : {}),
    ...(query.priceMin !== null ? { price_min: query.priceMin } : {}),
    ...(query.priceMax !== null ? { price_max: query.priceMax } : {}),
    sort_by: sortBy,
    ...(query.amenities.length > 0 ? { amenities: query.amenities } : {}),
  };
}

/** System context telling the model which listings the cards under its reply show. */
export function formatMatchContext(matches: AiRoomMatches): string {
  const lead =
    matches.type === 'exact'
      ? `${matches.total} listing(s) match the user's request; the top ${matches.properties.length} are below.`
      : 'No listing matches everything the user asked for. These are the closest alternatives; say plainly that they are not exact matches.';
  return `${lead}\nThe app shows these listings as preview cards under your reply, so keep the reply short, refer to them, and never mention a listing that is not below.\n${formatRoomContext(
    matches.properties
  )}`;
}
