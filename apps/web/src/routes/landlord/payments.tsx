import { createFileRoute, Outlet } from '@tanstack/react-router';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { LANDLORD_NAV } from '../../shared/navigation/nav';

export const Route = createFileRoute('/landlord/payments')({
  component: () => (
    <Protected role="landlord">
      <RoleShell nav={LANDLORD_NAV}>
        <Outlet />
      </RoleShell>
    </Protected>
  ),
});
