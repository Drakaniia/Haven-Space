import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { getProperties } from '../../landlord/properties.api';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import { PublicationToggle } from './PublicationToggle';
import { isFullProperty } from '../listing-status';
import {
  PropertyCard,
  PropertyCardList,
  PropertyCardSkeletonList,
  landlordFacts,
  listingPill,
  propertyAddress,
} from './PropertyCard';

/**
 * The landlord property card list — the single property list, rendered by
 * `/landlord/properties`. The `/landlord/listings` page that used to duplicate
 * it was removed (`landlord-property-detail-page` D2/R2).
 *
 * A card is now a **pure entry point** (D3/D13/R15): it opens the property
 * detail page and nothing else. Everything that used to hang off the card has a
 * proper home — the inline rooms accordion became the property's rooms page,
 * and the delete flow moved into the detail page's destructive zone (D18).
 * The one exception is the Publish / Unpublish toggle (issue #99).
 */
export function LandlordPropertyCards({ token, empty }: { token: string; empty: ReactNode }) {
  const properties = useQuery({
    queryKey: ['landlord-properties'],
    queryFn: () => getProperties(token),
    enabled: Boolean(token),
  });
  const { toasts, push, dismiss } = useToasts();

  if (properties.isLoading) {
    return <PropertyCardSkeletonList layout="tile" count={3} />;
  }

  if (properties.error) {
    return <ErrorState message={properties.error.message} />;
  }

  const rows = properties.data?.data.properties ?? [];

  if (rows.length === 0) {
    return <>{empty}</>;
  }

  return (
    <>
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      <PropertyCardList layout="tile">
        {rows.map(property => {
          const sharedCount = property.shared_landlord_count ?? 0;

          return (
            <PropertyCard
              key={property.id}
              layout="tile"
              occupancy={{ occupied: property.occupied_rooms, total: property.total_rooms }}
              title={property.name}
              propertyId={property.id}
              imageUrl={property.photos[0] ?? null}
              pill={listingPill(property.status, property.listing_moderation_status)}
              // Occupancy is a fact, not a status: a full property keeps its own
              // Draft/Published/Unpublished pill and gains this beside it (D16).
              badge={
                isFullProperty(property.total_rooms, property.occupied_rooms) ? 'Full' : undefined
              }
              address={propertyAddress(property)}
              actions={
                <PublicationToggle
                  token={token}
                  propertyId={property.id}
                  status={property.status}
                  size="sm"
                  onResult={(tone, message) => push({ tone, message })}
                />
              }
              facts={landlordFacts(property)}
              note={
                property.role === 'shared'
                  ? 'Shared access'
                  : sharedCount > 0
                    ? `Shared with ${sharedCount} landlord${sharedCount === 1 ? '' : 's'}`
                    : undefined
              }
            />
          );
        })}
      </PropertyCardList>
    </>
  );
}
