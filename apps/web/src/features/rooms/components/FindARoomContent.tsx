import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../../auth/auth-context';
import { getPopularLocations, listPublicRooms } from '../public.api';
import type {
  PublicListingsFilters,
  PublicListingsResponse,
} from '@haven-space/contracts/listings';
import type { AiRoomSearch } from '@haven-space/contracts/ai';
import { Button } from '../../../shared/ui/Button';
import { Icon } from '../../../shared/ui/Icon';
import { ListingMap } from './ListingMap';
import { MapModal } from './MapModal';
import { DEFAULT_FILTERS, isDefaultQuery, plural, priceRangeValue } from './find-a-room-helpers';
import { FindARoomFilterBar } from './FindARoomFilterBar';
import { FindARoomFilterSheet } from './FindARoomFilterSheet';
import { FindARoomHeader } from './FindARoomHeader';
import { FindARoomResultsList } from './FindARoomResultsList';

export function FindARoomContent({
  initialData,
  initialSearch,
  detailTo = '/rooms/$id',
}: {
  initialData?: PublicListingsResponse;
  /** Filters to open with, from the URL (Haven AI's "See all" link). */
  initialSearch?: AiRoomSearch;
  detailTo?: string;
}) {
  const { isAuthenticated } = useAuth();
  const [filters, setFilters] = useState<PublicListingsFilters>(() => ({
    ...DEFAULT_FILTERS,
    search: initialSearch?.search,
    price_min: initialSearch?.price_min,
    price_max: initialSearch?.price_max,
    sort_by: initialSearch?.sort_by ?? DEFAULT_FILTERS.sort_by,
  }));
  const [priceRange, setPriceRange] = useState(() =>
    priceRangeValue(initialSearch?.price_min, initialSearch?.price_max)
  );
  const [roomType, setRoomType] = useState('any');
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>(
    initialSearch?.amenities ?? []
  );
  const [amenitiesOpen, setAmenitiesOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  // `map` is the list beside a live map (the map column shows from `lg` up); `grid` is photo cards.
  const [view, setView] = useState<'map' | 'grid'>('map');
  // The listing whose card is hovered or whose pin was pressed; lights both at once.
  const [activeId, setActiveId] = useState<number | null>(null);
  // The side map is a desktop column; false during SSR so Mapbox never loads on a phone.
  const [isDesktop, setIsDesktop] = useState(false);
  const [searchInput, setSearchInput] = useState(initialSearch?.search ?? '');
  // The map opens in place so a visitor never loses their filters or scroll position
  // (spec `find-a-room-map-modal` D1/D6).
  const [mapOpen, setMapOpen] = useState(false);
  const resultsRef = useRef<HTMLElement>(null);
  const amenitiesRef = useRef<HTMLDivElement>(null);
  const amenitiesMenuId = useId();

  const query = useQuery({
    queryKey: ['rooms', filters],
    queryFn: () => listPublicRooms(filters),
    initialData: isDefaultQuery(filters) ? initialData : undefined,
    // Keep the current results on screen while a new filter loads, instead of
    // flashing the skeleton on every change.
    placeholderData: keepPreviousData,
  });

  const popular = useQuery({
    queryKey: ['popular-locations'],
    queryFn: () => getPopularLocations(5),
  });

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  // The amenities menu closes on an outside press or Escape, like any menu.
  useEffect(() => {
    if (!amenitiesOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && amenitiesRef.current?.contains(event.target)) return;
      setAmenitiesOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setAmenitiesOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [amenitiesOpen]);

  function applyPriceRange(value: string) {
    setPriceRange(value);
    if (value === 'any') {
      setFilters(f => ({ ...f, price_min: undefined, price_max: undefined, offset: 0 }));
      return;
    }
    const [min, max] = value.replace('+', '').split('-');
    if (max) {
      setFilters(f => ({ ...f, price_min: Number(min), price_max: Number(max), offset: 0 }));
    } else {
      setFilters(f => ({ ...f, price_min: Number(min), price_max: undefined, offset: 0 }));
    }
  }

  function applySort(value: string) {
    setFilters(f => ({ ...f, sort_by: value, offset: 0 }));
  }

  function toggleAmenity(amenity: string) {
    setSelectedAmenities(list =>
      list.includes(amenity) ? list.filter(a => a !== amenity) : [...list, amenity]
    );
  }

  function resetFilters() {
    setPriceRange('any');
    setRoomType('any');
    setSelectedAmenities([]);
    setSearchInput('');
    setFilters({ ...DEFAULT_FILTERS, limit: 20, offset: 0 });
  }

  function runSearch() {
    setFilters(f => ({ ...f, search: searchInput.trim() || undefined, offset: 0 }));
  }

  function clearSearch() {
    setSearchInput('');
    setFilters(f => ({ ...f, search: undefined, offset: 0 }));
  }

  function selectFromMap(id: number) {
    setActiveId(id);
    document
      .getElementById(`listing-${id}`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function goToPage(offset: number) {
    setFilters(f => ({ ...f, offset: Math.max(0, offset) }));
    resultsRef.current?.scrollIntoView({ block: 'start' });
  }

  const pageProperties = query.data?.data.properties ?? [];

  // Client-side filtering for amenities + property type (API filters by search/price/sort only)
  let properties = pageProperties;
  if (selectedAmenities.length > 0) {
    properties = properties.filter(p =>
      selectedAmenities.every(sel =>
        p.amenities.some(a => a.toLowerCase().includes(sel.toLowerCase()))
      )
    );
  }
  if (roomType !== 'any') {
    const normalized = roomType.replace('-', ' ');
    properties = properties.filter(
      p =>
        p.rooms.some(
          r =>
            r.type.toLowerCase().includes(normalized) ||
            r.room_name.toLowerCase().includes(normalized)
        ) || p.title.toLowerCase().includes(normalized)
    );
  }

  const apiTotal = query.data?.data.total_count;
  const totalCount = apiTotal ?? pageProperties.length;
  const limit = filters.limit ?? 20;
  const offset = filters.offset ?? 0;
  // A full page means there may be more; the API's total, when present, settles it.
  const hasNext =
    pageProperties.length >= limit && (apiTotal === undefined || offset + limit < apiTotal);
  const hasPrev = offset > 0;
  const pageNumber = Math.floor(offset / limit) + 1;

  const clientFiltered = selectedAmenities.length > 0 || roomType !== 'any';
  const filterCount =
    (priceRange !== 'any' ? 1 : 0) + (roomType !== 'any' ? 1 : 0) + selectedAmenities.length;
  const hasActiveFilters = filterCount > 0 || Boolean(filters.search);
  const updating = query.isFetching && query.isPlaceholderData;

  const splitView = view === 'map' && !query.error && (query.isPending || properties.length > 0);

  const countHeading = clientFiltered
    ? `${plural(properties.length, 'match', 'matches')} on this page`
    : plural(totalCount, 'place to stay', 'places to stay');

  return (
    <div className="bg-cream">
      {/* ================= HEADER ================= */}
      <FindARoomHeader
        filters={filters}
        setFilters={setFilters}
        searchInput={searchInput}
        setSearchInput={setSearchInput}
        runSearch={runSearch}
        onOpenMap={() => setMapOpen(true)}
        popular={popular}
        isAuthenticated={isAuthenticated}
      />

      {/* ================= FILTER BAR ================= */}
      <FindARoomFilterBar
        filters={filters}
        setSheetOpen={setSheetOpen}
        filterCount={filterCount}
        priceRange={priceRange}
        applyPriceRange={applyPriceRange}
        roomType={roomType}
        setRoomType={setRoomType}
        amenitiesRef={amenitiesRef}
        amenitiesOpen={amenitiesOpen}
        setAmenitiesOpen={setAmenitiesOpen}
        amenitiesMenuId={amenitiesMenuId}
        selectedAmenities={selectedAmenities}
        toggleAmenity={toggleAmenity}
        hasActiveFilters={hasActiveFilters}
        resetFilters={resetFilters}
        applySort={applySort}
        view={view}
        setView={setView}
        clearSearch={clearSearch}
      />

      {/* ================= RESULTS ================= */}
      <section
        ref={resultsRef}
        aria-labelledby="find-a-room-results"
        className="mx-auto max-w-7xl scroll-mt-32 px-4 pb-16 sm:px-6 lg:px-8"
      >
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1 pb-6 pt-8">
          <div aria-live="polite">
            <h2 id="find-a-room-results" className="display-md text-ink">
              {query.isPending ? 'Finding rooms…' : countHeading}
            </h2>
            <p className="mt-1.5 text-sm text-gray-ink">
              {clientFiltered
                ? `Amenity and type filters narrow the ${plural(
                    pageProperties.length,
                    'place'
                  )} on this page.`
                : filters.search
                ? `Results for “${filters.search}”.`
                : 'Boarding houses, dorms and apartments listed on Haven Space.'}
            </p>
          </div>
          {updating ? (
            <p className="text-sm text-gray-ink" role="status">
              Updating…
            </p>
          ) : null}
        </div>

        <div
          className={
            splitView
              ? 'lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,6fr)] lg:items-start lg:gap-6'
              : ''
          }
        >
          <div className="min-w-0">
            <FindARoomResultsList
              query={query}
              view={view}
              properties={properties}
              hasActiveFilters={hasActiveFilters}
              resetFilters={resetFilters}
              updating={updating}
              detailTo={detailTo}
              activeId={activeId}
              setActiveId={setActiveId}
            />

            {!query.isPending && !query.error && (hasPrev || hasNext) ? (
              <nav
                aria-label="Pages"
                className="mt-10 flex items-center justify-between gap-3 border-t border-border pt-6"
              >
                <Button
                  variant="outline"
                  disabled={!hasPrev || updating}
                  onClick={() => goToPage(offset - limit)}
                >
                  <Icon name="chevronLeft" size={16} />
                  Previous
                </Button>
                <p className="tabular text-sm text-gray-ink">Page {pageNumber}</p>
                <Button
                  variant="outline"
                  disabled={!hasNext || updating}
                  onClick={() => goToPage(offset + limit)}
                >
                  Next
                  <Icon name="chevronRight" size={16} />
                </Button>
              </nav>
            ) : null}
          </div>

          {/* The map column only exists from `lg` up; smaller screens use the Map dialog. */}
          {splitView && isDesktop ? (
            <ListingMap
              properties={properties}
              activeId={activeId}
              onSelect={selectFromMap}
              detailTo={detailTo}
              className="sticky top-36 h-[calc(100vh-10rem)] min-h-[24rem]"
            />
          ) : null}
        </div>
      </section>

      {/* ================= MOBILE FILTER SHEET ================= */}
      <FindARoomFilterSheet
        sheetOpen={sheetOpen}
        setSheetOpen={setSheetOpen}
        resetFilters={resetFilters}
        hasActiveFilters={hasActiveFilters}
        query={query}
        countHeading={countHeading}
        priceRange={priceRange}
        applyPriceRange={applyPriceRange}
        roomType={roomType}
        setRoomType={setRoomType}
        selectedAmenities={selectedAmenities}
        toggleAmenity={toggleAmenity}
      />

      <MapModal open={mapOpen} onClose={() => setMapOpen(false)} />
    </div>
  );
}
