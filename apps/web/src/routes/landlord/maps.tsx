import { createFileRoute } from '@tanstack/react-router';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { MapEmbed } from '../../features/rooms/components/MapEmbed';
import { MapLocationControl } from '../../features/rooms/components/MapLocationControl';
import { PageHeader } from '../../shared/ui/PageHeader';
import { mapUrlForCoordinates } from '../../features/rooms/maps';
import { LANDLORD_NAV } from '../../shared/navigation/nav';
import { useMapLocation } from '../../features/rooms/use-map-location';

export const Route = createFileRoute('/landlord/maps')({
  component: LandlordMapsPage,
});

function LandlordMapsPage() {
  const location = useMapLocation();
  const pin = location.coordinates;
  return (
    <Protected role="landlord">
      <RoleShell nav={LANDLORD_NAV}>
        <PageHeader icon="map" title="Property map view" />
        <MapLocationControl state={location} />
        <MapEmbed
          title="Haven Space map"
          heightClass="h-[70vh] sm:h-[80vh]"
          url={pin ? mapUrlForCoordinates(pin.latitude, pin.longitude) : undefined}
        />
      </RoleShell>
    </Protected>
  );
}
