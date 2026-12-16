import type { ListingDetail } from '@haven-space/contracts/listings';
import { DetailSection } from './RoomDetailParts';

function Stars({ rating }: { rating: number }) {
  const clamped = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-label={`${rating.toFixed(1)} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map(star => (
        <span
          key={star}
          aria-hidden="true"
          className={star <= clamped ? 'text-ink' : 'text-border-strong'}
        >
          ★
        </span>
      ))}
    </span>
  );
}

export function RoomDetailReviews({
  listing,
  hasRating,
}: {
  listing: ListingDetail;
  hasRating: boolean;
}) {
  return (
    <DetailSection title="Reviews">
      {hasRating ? (
        <div className="flex flex-wrap items-center gap-5">
          <p className="tabular font-display text-5xl font-medium leading-none tracking-[-0.03em] text-ink">
            {listing.rating.toFixed(1)}
          </p>
          <div>
            <Stars rating={listing.rating} />
            <p className="mt-1 text-sm text-gray-ink">
              Based on {listing.reviews} review{listing.reviews === 1 ? '' : 's'}
            </p>
          </div>
        </div>
      ) : (
        <p className="text-gray-ink">
          No reviews yet. Boarders can review a place after their stay.
        </p>
      )}
    </DetailSection>
  );
}
