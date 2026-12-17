import { createFileRoute } from '@tanstack/react-router';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { LandlordMaintenancePage } from '../../features/maintenance/components/LandlordMaintenancePage';
import { LANDLORD_NAV } from '../../shared/navigation/nav';

export const Route = createFileRoute('/landlord/maintenance')({
  validateSearch: (search: Record<string, unknown>): { request?: number } => {
    const request = Number(search?.request);

    return Number.isInteger(request) && request > 0 ? { request } : {};
  },
  component: () => (
    <Protected role="landlord">
      <MaintenanceRoute />
    </Protected>
  ),
});

function MaintenanceRoute() {
  const { request } = Route.useSearch();

  return (
    <RoleShell nav={LANDLORD_NAV}>
      <LandlordMaintenancePage initialRequestId={request} />
    </RoleShell>
  );
}
