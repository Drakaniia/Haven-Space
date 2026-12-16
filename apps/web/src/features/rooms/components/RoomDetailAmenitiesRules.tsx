import type { ListingDetail } from '@haven-space/contracts/listings';
import { Icon } from '../../../shared/ui/Icon';
import { amenityIcon } from './detail-helpers';
import { DetailSection } from './RoomDetailParts';

export function RoomDetailAmenitiesRules({
  listing,
  rules,
}: {
  listing: ListingDetail;
  rules: string[];
}) {
  return (
    <>
      <DetailSection title="Amenities">
        {listing.amenities.length > 0 ? (
          <ul className="grid grid-cols-1 gap-x-6 gap-y-3 min-[420px]:grid-cols-2 lg:grid-cols-3">
            {listing.amenities.map(amenity => (
              <li key={amenity} className="flex items-center gap-3 text-sm text-ink">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-mint text-primary">
                  <Icon name={amenityIcon(amenity)} size={18} />
                </span>
                <span className="min-w-0">{amenity}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-gray-ink">No amenities listed for this property.</p>
        )}
      </DetailSection>

      <DetailSection title="House rules">
        {rules.length > 0 ? (
          <ul className="divide-y divide-border rounded-2xl border border-border/80 bg-surface">
            {rules.map((rule, index) => (
              <li key={rule + index} className="flex gap-3 px-4 py-3.5">
                <Icon name="check" size={18} className="mt-0.5 shrink-0 text-primary" />
                <p className="text-sm leading-relaxed text-gray-ink">{rule}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-gray-ink">
            No house rules listed. Ask the landlord before you move in.
          </p>
        )}
      </DetailSection>
    </>
  );
}
