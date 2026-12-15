import { createFileRoute, Outlet } from '@tanstack/react-router';
import { Protected } from '../../components/auth/Protected';
import { RoleShell } from '../../components/layout/RoleShell';
import { RoommateTabs } from '../../components/roommates/RoommateTabs';
import { useBoarderNav } from '../../lib/use-boarder-nav';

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
