import { createFileRoute, Outlet } from '@tanstack/react-router';
import { RequireTenancy } from '../../features/boarder/components/FeatureGate';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { useBoarderNav } from '../../features/boarder/use-boarder-nav';

export const Route = createFileRoute('/boarder/payments')({
  component: PaymentsLayout,
});

function PaymentsLayout() {
  const nav = useBoarderNav();
  return (
    <Protected role="boarder">
      <RoleShell nav={nav}>
        <RequireTenancy>
          <Outlet />
        </RequireTenancy>
      </RoleShell>
    </Protected>
  );
}
