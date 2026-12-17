import type { UseQueryResult } from '@tanstack/react-query';
import type { PublicListingsResponse } from '@haven-space/contracts/listings';
import { Button } from '../../../shared/ui/Button';
import { Drawer } from '../../../shared/ui/Drawer';
import { Field, SelectInput } from '../../../shared/ui/Field';
import { AMENITY_OPTIONS, priceOptions, TYPE_OPTIONS } from './find-a-room-helpers';
import { AmenityCheckbox } from './FindARoomFilterControls';

export function FindARoomFilterSheet({
  sheetOpen,
  setSheetOpen,
  resetFilters,
  hasActiveFilters,
  query,
  countHeading,
  priceRange,
  applyPriceRange,
  roomType,
  setRoomType,
  selectedAmenities,
  toggleAmenity,
}: {
  sheetOpen: boolean;
  setSheetOpen: (open: boolean) => void;
  resetFilters: () => void;
  hasActiveFilters: boolean;
  query: UseQueryResult<PublicListingsResponse>;
  countHeading: string;
  priceRange: string;
  applyPriceRange: (value: string) => void;
  roomType: string;
  setRoomType: (value: string) => void;
  selectedAmenities: string[];
  toggleAmenity: (amenity: string) => void;
}) {
  return (
    <Drawer
      open={sheetOpen}
      title="Filters"
      onClose={() => setSheetOpen(false)}
      footer={
        <div className="flex items-center gap-3">
          <Button type="button" variant="ghost" onClick={resetFilters} disabled={!hasActiveFilters}>
            Clear all
          </Button>
          <Button type="button" className="flex-1" onClick={() => setSheetOpen(false)}>
            {query.isPending ? 'Show results' : `Show ${countHeading}`}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Price range" htmlFor="sheet-price">
          <SelectInput
            id="sheet-price"
            value={priceRange}
            onChange={e => applyPriceRange(e.target.value)}
          >
            {priceOptions(priceRange).map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field label="Property type" htmlFor="sheet-type">
          <SelectInput id="sheet-type" value={roomType} onChange={e => setRoomType(e.target.value)}>
            {TYPE_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-ink">Amenities</legend>
          <div className="grid grid-cols-1 gap-1 min-[380px]:grid-cols-2">
            {AMENITY_OPTIONS.map(amenity => (
              <AmenityCheckbox
                key={amenity}
                amenity={amenity}
                checked={selectedAmenities.includes(amenity)}
                onToggle={() => toggleAmenity(amenity)}
              />
            ))}
          </div>
        </fieldset>
      </div>
    </Drawer>
  );
}
