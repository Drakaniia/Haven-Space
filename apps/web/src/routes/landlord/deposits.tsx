import { createFileRoute } from '@tanstack/react-router';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { Deposits } from '../../features/deposits/Deposits';
import { LANDLORD_NAV } from '../../shared/navigation/nav';
export const Route = createFileRoute('/landlord/deposits')({ component: DepositPage });
function DepositPage() {
  const nav = LANDLORD_NAV;
  return (
    <Protected role="landlord">
      <RoleShell nav={nav}>
        <Deposits role="landlord" />
      </RoleShell>
    </Protected>
  );
}
