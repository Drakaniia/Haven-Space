import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { PublicListingsFilters } from '@haven-space/contracts/listings';
import { Button } from '../../../shared/ui/Button';
import { SelectInput } from '../../../shared/ui/Field';
import { Icon } from '../../../shared/ui/Icon';
import { AMENITY_OPTIONS, priceOptions, SORT_OPTIONS, TYPE_OPTIONS } from './find-a-room-helpers';
import { AmenityCheckbox, FilterTag, ViewToggle } from './FindARoomFilterControls';

export function FindARoomFilterBar({
  filters,
  setSheetOpen,
  filterCount,
  priceRange,
  applyPriceRange,
  roomType,
  setRoomType,
  amenitiesRef,
  amenitiesOpen,
  setAmenitiesOpen,
  amenitiesMenuId,
  selectedAmenities,
  toggleAmenity,
  hasActiveFilters,
  resetFilters,
  applySort,
  view,
  setView,
  clearSearch,
}: {
  filters: PublicListingsFilters;
  setSheetOpen: (open: boolean) => void;
  filterCount: number;
  priceRange: string;
  applyPriceRange: (value: string) => void;
  roomType: string;
  setRoomType: (value: string) => void;
  amenitiesRef: RefObject<HTMLDivElement | null>;
  amenitiesOpen: boolean;
  setAmenitiesOpen: Dispatch<SetStateAction<boolean>>;
  amenitiesMenuId: string;
  selectedAmenities: string[];
  toggleAmenity: (amenity: string) => void;
  hasActiveFilters: boolean;
  resetFilters: () => void;
  applySort: (value: string) => void;
  view: 'map' | 'grid';
  setView: (view: 'map' | 'grid') => void;
  clearSearch: () => void;
}) {
  return (
    <div className="chrome-topbar sticky top-16 z-30 border-b border-border">
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-3 sm:px-6 lg:px-8">
        {/* Phones and small tablets: one button opens the filter sheet. */}
        <Button
          type="button"
          variant="outline"
          onClick={() => setSheetOpen(true)}
          aria-haspopup="dialog"
          className="md:hidden"
        >
          <Icon name="settings" size={16} />
          Filters
          {filterCount > 0 ? (
            <span className="tabular ml-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary-strong px-1.5 text-xs text-white">
              {filterCount}
            </span>
          ) : null}
        </Button>

        {/* Tablet and desktop: the filters themselves. */}
        <div className="hidden min-w-0 items-center gap-2 md:flex">
          <SelectInput
            aria-label="Price range"
            value={priceRange}
            onChange={e => applyPriceRange(e.target.value)}
            className="w-auto min-w-[9.5rem] cursor-pointer"
          >
            {priceOptions(priceRange).map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>
          <SelectInput
            aria-label="Property type"
            value={roomType}
            onChange={e => setRoomType(e.target.value)}
            className="w-auto min-w-[11.5rem] whitespace-nowrap cursor-pointer"
          >
            {TYPE_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>

          <div className="relative" ref={amenitiesRef}>
            <button
              type="button"
              aria-expanded={amenitiesOpen}
              aria-controls={amenitiesMenuId}
              onClick={() => setAmenitiesOpen(o => !o)}
              className={`flex items-center gap-2 whitespace-nowrap rounded-xl border bg-surface px-3.5 py-2.5 text-base text-ink transition-[border-color,box-shadow] duration-150 hover:border-primary/50 ${
                selectedAmenities.length > 0 ? 'border-primary/60' : 'border-border-strong'
              }`}
            >
              {selectedAmenities.length > 0
                ? `Amenities · ${selectedAmenities.length}`
                : 'Amenities'}
              <Icon
                name="chevronDown"
                size={16}
                className={`text-muted transition-transform duration-150 ${
                  amenitiesOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {amenitiesOpen ? (
              <div
                id={amenitiesMenuId}
                role="group"
                aria-label="Amenities"
                className="menu-pop absolute left-0 top-full z-50 mt-2 w-60 rounded-2xl border border-border bg-surface p-2 shadow-pop [transform-origin:top_left]"
              >
                {AMENITY_OPTIONS.map(amenity => (
                  <AmenityCheckbox
                    key={amenity}
                    amenity={amenity}
                    checked={selectedAmenities.includes(amenity)}
                    onToggle={() => toggleAmenity(amenity)}
                  />
                ))}
              </div>
            ) : null}
          </div>

          {hasActiveFilters ? (
            <Button type="button" variant="ghost" onClick={resetFilters}>
              Clear all
            </Button>
          ) : null}
        </div>

        {/* Always visible: sort and layout. */}
        <div className="ml-auto flex items-center gap-2">
          <SelectInput
            aria-label="Sort by"
            value={filters.sort_by ?? 'newest'}
            onChange={e => applySort(e.target.value)}
            className="w-auto max-w-[11rem] cursor-pointer sm:max-w-none"
          >
            {SORT_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>
          <div
            role="group"
            aria-label="Layout"
            className="hidden items-center rounded-xl border border-border-strong bg-surface p-1 sm:flex"
          >
            <ViewToggle
              label="List and map view"
              icon="map"
              active={view === 'map'}
              onClick={() => setView('map')}
            />
            <ViewToggle
              label="Grid view"
              icon="grid"
              active={view === 'grid'}
              onClick={() => setView('grid')}
            />
          </div>
        </div>
      </div>

      {/* Active filters, each removable on its own. */}
      {hasActiveFilters ? (
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-4 pb-3 sm:px-6 lg:px-8">
          {filters.search ? (
            <FilterTag
              label={`“${filters.search}”`}
              onRemove={clearSearch}
              removeLabel="Clear search"
            />
          ) : null}
          {priceRange !== 'any' ? (
            <FilterTag
              label={
                priceOptions(priceRange).find(o => o.value === priceRange)?.label ?? priceRange
              }
              onRemove={() => applyPriceRange('any')}
              removeLabel="Remove price filter"
            />
          ) : null}
          {roomType !== 'any' ? (
            <FilterTag
              label={TYPE_OPTIONS.find(o => o.value === roomType)?.label ?? roomType}
              onRemove={() => setRoomType('any')}
              removeLabel="Remove type filter"
            />
          ) : null}
          {selectedAmenities.map(amenity => (
            <FilterTag
              key={amenity}
              label={amenity}
              onRemove={() => toggleAmenity(amenity)}
              removeLabel={`Remove ${amenity} filter`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
