import { createFileRoute } from '@tanstack/react-router';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { PlaceholderPage } from '../../shared/ui/PlaceholderPage';
import { LANDLORD_NAV } from '../../shared/navigation/nav';

export const Route = createFileRoute('/landlord/pricing')({
  component: () => (
    <Protected role="landlord">
      <RoleShell nav={LANDLORD_NAV}>
        <PlaceholderPage
          icon="flag"
          title="Simple, Transparent Pricing"
          notice="Landlord Premium"
          message={
            <>
              <p>
                List unlimited properties, accept applications, and manage boarders with no credit
                card required. Cancel anytime.
              </p>
              <p>
                What&apos;s included: unlimited listings, application management, boarder
                management, announcements, and payment tracking.
              </p>
            </>
          }
        />
      </RoleShell>
    </Protected>
  ),
});
