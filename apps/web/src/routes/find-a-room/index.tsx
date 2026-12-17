import { createFileRoute } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { PublicLayout } from '../../shared/layout/PublicLayout';
import { FindARoomContent } from '../../features/rooms/components/FindARoomContent';
import { listPublicRooms } from '../../features/rooms/public.api';
import type { PublicListingsFilters } from '@haven-space/contracts/listings';
import type { AiRoomSearch } from '@haven-space/contracts/ai';

const loadRooms = createServerFn({ method: 'GET' })
  .validator((data: PublicListingsFilters) => data)
  // Resolve the API host from `lib/config` rather than the Pages env var: the
  // project's `API_BASE_URL` binding went stale and pointed at a dead workers.dev
  // subdomain, so SSR fetch failed (Cloudflare 530) while the browser worked.
  .handler(({ data }) => listPublicRooms(data));

function positiveNumber(value: unknown): number | undefined {
  const parsed = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(parsed) && parsed >= 0
    ? parsed
    : undefined;
}

/** Optional filters in the URL, e.g. from Haven AI's "See all" link. Non-throwing. */
function validateSearch(search: Record<string, unknown>): AiRoomSearch {
  const amenities = Array.isArray(search.amenities)
    ? search.amenities.filter((item): item is string => typeof item === 'string')
    : [];
  return {
    search: typeof search.search === 'string' && search.search ? search.search : undefined,
    price_min: positiveNumber(search.price_min),
    price_max: positiveNumber(search.price_max),
    sort_by: typeof search.sort_by === 'string' && search.sort_by ? search.sort_by : undefined,
    amenities: amenities.length > 0 ? amenities : undefined,
  };
}

export const Route = createFileRoute('/find-a-room/')({
  validateSearch,
  loader: () => loadRooms({ data: { sort_by: 'newest', limit: 20, offset: 0 } }),
  component: () => {
    const initialData = Route.useLoaderData();
    const initialSearch = Route.useSearch();
    return (
      <PublicLayout>
        <FindARoomContent initialData={initialData} initialSearch={initialSearch} />
      </PublicLayout>
    );
  },
});
