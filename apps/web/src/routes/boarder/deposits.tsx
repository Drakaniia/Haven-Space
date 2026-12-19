import { createFileRoute } from '@tanstack/react-router';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { Deposits } from '../../features/deposits/Deposits';
import { useBoarderNav } from '../../features/boarder/use-boarder-nav';
export const Route = createFileRoute('/boarder/deposits')({ component: DepositPage });
function DepositPage() {
  const nav = useBoarderNav();
  return (
    <Protected role="boarder">
      <RoleShell nav={nav}>
        <Deposits role="boarder" />
      </RoleShell>
    </Protected>
  );
}
