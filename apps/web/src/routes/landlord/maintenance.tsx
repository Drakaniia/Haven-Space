import { createFileRoute, Link } from '@tanstack/react-router';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { buttonClasses } from '../../shared/ui/Button';
import { PlaceholderPage } from '../../shared/ui/PlaceholderPage';
import { LANDLORD_NAV } from '../../shared/navigation/nav';

export const Route = createFileRoute('/landlord/maintenance')({
  component: () => (
    <Protected role="landlord">
      <RoleShell nav={LANDLORD_NAV}>
        <PlaceholderPage
          icon="kitchen"
          title="Maintenance requests"
          notice="Maintenance tracking is not built yet."
          message="Requests from boarders will be listed here once maintenance tracking ships. Until then, coordinate repairs through Messages."
          action={
            <Link
              to="/landlord/messages"
              className={buttonClasses({ variant: 'outline', size: 'sm' })}
            >
              Go to Messages
            </Link>
          }
        />
      </RoleShell>
    </Protected>
  ),
});
