import { createFileRoute, Outlet } from '@tanstack/react-router';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { useBoarderNav } from '../../features/boarder/use-boarder-nav';

export const Route = createFileRoute('/boarder/applications')({
  component: ApplicationsLayout,
});

function ApplicationsLayout() {
  const nav = useBoarderNav();
  return (
    <Protected role="boarder">
      <RoleShell nav={nav}>
        <Outlet />
      </RoleShell>
    </Protected>
  );
}
