import type { Dispatch, SetStateAction } from 'react';
import { Link } from '@tanstack/react-router';
import type { PublicListingsFilters } from '@haven-space/contracts/listings';
import type { getPopularLocations } from '../public.api';
import { Button } from '../../../shared/ui/Button';
import { Icon } from '../../../shared/ui/Icon';

export function FindARoomHeader({
  filters,
  setFilters,
  searchInput,
  setSearchInput,
  runSearch,
  onOpenMap,
  popular,
  isAuthenticated,
}: {
  filters: PublicListingsFilters;
  setFilters: Dispatch<SetStateAction<PublicListingsFilters>>;
  searchInput: string;
  setSearchInput: (value: string) => void;
  runSearch: () => void;
  onOpenMap: () => void;
  popular: { data: Awaited<ReturnType<typeof getPopularLocations>> | undefined };
  isAuthenticated: boolean;
}) {
  return (
    <section className="paper-grain border-b border-border">
      <div className="rise-in mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <p className="kicker">Find a room</p>
        <h1 className="mt-2 font-display text-3xl font-medium leading-tight text-ink sm:text-4xl">
          Boarding houses near your school and work
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-ink">
          Browse verified rooms, compare rent and amenities, then request a tour or apply in a few
          steps.
        </p>

        <form
          role="search"
          className="mt-5 flex max-w-3xl flex-col gap-2 sm:flex-row sm:items-center"
          onSubmit={e => {
            e.preventDefault();
            runSearch();
          }}
        >
          <div className="relative flex-1">
            <label htmlFor="find-a-room-search" className="sr-only">
              Search by location, university or property name
            </label>
            <Icon
              name="search"
              size={20}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              id="find-a-room-search"
              type="search"
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
              placeholder="Location, university or property name"
              className="h-12 w-full rounded-xl border border-primary/40 bg-surface pl-11 pr-4 text-base text-ink shadow-card transition-[border-color,box-shadow] duration-150 placeholder:text-muted focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15"
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="lg" className="flex-1 sm:flex-none">
              Search
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={onOpenMap}
              aria-haspopup="dialog"
            >
              <Icon name="map" size={18} />
              Map
            </Button>
          </div>
        </form>

        {popular.data && popular.data.data.locations.length > 0 ? (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="text-sm text-gray-ink">Popular:</span>
            {popular.data.data.locations.map(location => {
              const active = filters.search === location.search_value;
              return (
                <button
                  key={location.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSearchInput(location.search_value);
                    setFilters(f => ({ ...f, search: location.search_value, offset: 0 }));
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-[background-color,border-color,color] duration-150 ${
                    active
                      ? 'border-primary/40 bg-mint text-primary-dark'
                      : 'border-border bg-surface text-gray-ink hover:border-border-strong hover:text-ink'
                  }`}
                >
                  {active ? <Icon name="check" size={14} /> : null}
                  {location.name}
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Guest CTA — hidden for signed-in users */}
        {!isAuthenticated ? (
          <p className="mt-6 text-sm text-gray-ink">
            Want to apply for a room?{' '}
            <Link
              to="/auth/login"
              className="font-semibold text-primary underline underline-offset-[3px] hover:text-primary-hover"
            >
              Log in or sign up
            </Link>
          </p>
        ) : null}
      </div>
    </section>
  );
}
