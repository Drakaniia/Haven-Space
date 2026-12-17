import { createFileRoute } from '@tanstack/react-router';
import { RequireTenancy } from '../../features/boarder/components/FeatureGate';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { BoarderMaintenancePage } from '../../features/maintenance/components/BoarderMaintenancePage';
import { useBoarderNav } from '../../features/boarder/use-boarder-nav';

export const Route = createFileRoute('/boarder/maintenance')({
  validateSearch: (search: Record<string, unknown>): { request?: number } => {
    const request = Number(search?.request);

    return Number.isInteger(request) && request > 0 ? { request } : {};
  },
  component: () => (
    <Protected role="boarder">
      <MaintenanceRoute />
    </Protected>
  ),
});

function MaintenanceRoute() {
  const nav = useBoarderNav();
  const { request } = Route.useSearch();

  return (
    <RoleShell nav={nav}>
      <RequireTenancy>
        <BoarderMaintenancePage initialRequestId={request} />
      </RequireTenancy>
    </RoleShell>
  );
}
