import { createFileRoute, Outlet } from '@tanstack/react-router';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { RoommateTabs } from '../../features/roommates/components/RoommateTabs';
import { useBoarderNav } from '../../features/boarder/use-boarder-nav';

/**
 * Roommate Finder (issue #101). Open to every boarder, with or without a
 * tenancy — finding a roommate usually happens before booking, so no
 * `RequireTenancy`.
 */
export const Route = createFileRoute('/boarder/roommates')({
  component: RoommatesLayout,
});

function RoommatesLayout() {
  const nav = useBoarderNav();
  return (
    <Protected role="boarder">
      <RoleShell nav={nav}>
        <RoommateTabs />
        <Outlet />
      </RoleShell>
    </Protected>
  );
}
