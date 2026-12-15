import { createFileRoute } from '@tanstack/react-router';
import { Protected } from '../../features/auth/components/Protected';
import { LandlordCalendar } from '../../features/calendar/components/LandlordCalendar';
import { RoleShell } from '../../shared/layout/RoleShell';
import { LANDLORD_NAV } from '../../shared/navigation/nav';

export const Route = createFileRoute('/landlord/calendar')({
  component: () => (
    <Protected role="landlord">
      <RoleShell nav={LANDLORD_NAV}>
        <LandlordCalendar />
      </RoleShell>
    </Protected>
  ),
});
