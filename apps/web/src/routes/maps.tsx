import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { PublicLayout } from '../shared/layout/PublicLayout';
import {
  LOCATION_SUBTITLE,
  MapEmbed,
  mapSubtitle,
  type MapPin,
} from '../features/rooms/components/MapEmbed';
import { MapLocationControl } from '../features/rooms/components/MapLocationControl';
import { buttonClasses } from '../shared/ui/Button';
import { PageHeader } from '../shared/ui/PageHeader';
import { useMapLocation } from '../features/rooms/use-map-location';
import { listAllPublicRooms } from '../features/rooms/public.api';

export const Route = createFileRoute('/maps')({
  component: MapsPage,
});

function MapsPage() {
  const location = useMapLocation();
  const pin = location.coordinates;
  const { data: listings } = useQuery({
    queryKey: ['public-rooms', 'map'],
    queryFn: () => listAllPublicRooms(),
  });
  const pins = useMemo<MapPin[]>(
    () =>
      (listings ?? []).flatMap(listing =>
        listing.latitude != null && listing.longitude != null
          ? [
              {
                id: listing.id,
                latitude: listing.latitude,
                longitude: listing.longitude,
                label: listing.title,
                href: `/rooms/${listing.id}`,
              },
            ]
          : []
      ),
    [listings]
  );
  return (
    <PublicLayout>
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <PageHeader
          title="Explore the map"
          subtitle={pin ? LOCATION_SUBTITLE : mapSubtitle()}
          actions={
            // The control owns a bottom margin for its stacked layout; cancel it in the header row.
            <div className="-mb-4">
              <MapLocationControl state={location} />
            </div>
          }
        />

        <div className="overflow-hidden rounded-2xl border border-border bg-subtle shadow-card">
          <MapEmbed
            title="Haven Space map"
            heightClass="h-[60vh] sm:h-[70vh]"
            coordinates={pin ?? undefined}
            pins={pins}
          />
        </div>

        <div className="mt-6 flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <p className="max-w-xl text-[0.9375rem] leading-relaxed text-gray-ink">
            The map is for getting a feel for the area. For rooms with prices, photos and
            availability, browse the listings.
          </p>
          <Link to="/find-a-room" className={buttonClasses({ variant: 'outline' })}>
            Browse rooms
          </Link>
        </div>
      </div>
    </PublicLayout>
  );
}
