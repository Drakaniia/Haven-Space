import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useAuth } from '../../features/auth/auth-context';
import { getProperties } from '../../features/landlord/properties.api';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { MapEmbed, type MapPin } from '../../features/rooms/components/MapEmbed';
import { MapLocationControl } from '../../features/rooms/components/MapLocationControl';
import { PageHeader } from '../../shared/ui/PageHeader';
import { LANDLORD_NAV } from '../../shared/navigation/nav';
import { useMapLocation } from '../../features/rooms/use-map-location';

export const Route = createFileRoute('/landlord/maps')({
  component: LandlordMapsPage,
});

function LandlordMapsPage() {
  const location = useMapLocation();
  const pin = location.coordinates;
  const { token } = useAuth();
  const { data } = useQuery({
    queryKey: ['landlord-properties'],
    queryFn: () => getProperties(token!),
    enabled: Boolean(token),
  });
  const pins = useMemo<MapPin[]>(
    () =>
      (data?.data.properties ?? []).flatMap(property =>
        property.latitude != null && property.longitude != null
          ? [
              {
                id: property.id,
                latitude: property.latitude,
                longitude: property.longitude,
                label: property.name,
                href: `/landlord/properties/${property.id}`,
              },
            ]
          : []
      ),
    [data]
  );
  return (
    <Protected role="landlord">
      <RoleShell nav={LANDLORD_NAV}>
        <PageHeader icon="map" title="Property map view" />
        <MapLocationControl state={location} />
        <MapEmbed
          title="Haven Space map"
          heightClass="h-[70vh] sm:h-[80vh]"
          coordinates={pin ?? undefined}
          pins={pins}
        />
      </RoleShell>
    </Protected>
  );
}
