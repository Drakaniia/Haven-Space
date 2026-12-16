import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { buttonClasses } from '../../shared/ui/Button';
import { PageHeader } from '../../shared/ui/PageHeader';
import {
  getAcceptedApplications,
  getBoarderAnnouncements,
  getTenancy,
} from '../../features/boarder/boarder.api';
import { getThreads } from '../../features/messages/messages.api';
import { getBoarderPayments } from '../../features/payments/payments.api';
import { useAuth } from '../../features/auth/auth-context';
import { getBoarderNav } from '../../shared/navigation/nav';
import { useBoarderStatus } from '../../features/boarder/use-boarder-nav';
import { AnnouncementCard } from '../../features/boarder/components/AnnouncementCard';
import { MessagesCard } from '../../features/boarder/components/MessagesCard';
import { RentCard } from '../../features/boarder/components/RentCard';
import { TenancyCard } from '../../features/boarder/components/TenancyCard';

export const Route = createFileRoute('/boarder/')({
  component: () => (
    <Protected role="boarder">
      <BoarderDashboard />
    </Protected>
  ),
});

function BoarderDashboard() {
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const status = useBoarderStatus();
  const nav = getBoarderNav(status);
  const confirmed = status === 'confirmed';

  const tenancy = useQuery({
    queryKey: ['tenancy'],
    queryFn: () => getTenancy(token!),
    enabled: Boolean(token),
  });
  const accepted = useQuery({
    queryKey: ['accepted'],
    queryFn: () => getAcceptedApplications(token!),
    enabled: Boolean(token),
  });
  const ledger = useQuery({
    queryKey: ['boarder-payments'],
    queryFn: () => getBoarderPayments(token!),
    enabled: Boolean(token) && confirmed,
    refetchOnWindowFocus: true,
  });
  const threads = useQuery({
    queryKey: ['message-threads'],
    queryFn: () => getThreads(token!),
    enabled: Boolean(token) && confirmed,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
  const announcements = useQuery({
    queryKey: ['announcements'],
    queryFn: () => getBoarderAnnouncements(token!),
    enabled: Boolean(token) && confirmed,
  });

  // Spec R9: the dashboard is tenancy-scoped — non-confirmed boarders are
  // redirected to Applications instead of seeing a dashboard for a home they
  // don't have yet.
  useEffect(() => {
    if (status !== 'confirmed') void navigate({ to: '/boarder/applications', replace: true });
  }, [status, navigate]);

  if (status !== 'confirmed') return null;

  const tenancyData = tenancy.data?.data ?? null;
  const acceptedCount = accepted.data?.data.length ?? 0;
  const propertyName = tenancyData
    ? String(tenancyData.property_name ?? 'your boarding house')
    : null;

  return (
    <RoleShell nav={nav}>
      <div className="rise-in">
        <PageHeader
          title={`Welcome home${user?.first_name ? `, ${user.first_name}` : ''}`}
          subtitle={
            propertyName
              ? `Here's what needs your attention at ${propertyName} today.`
              : "Here's what needs your attention today."
          }
        />
      </div>

      {acceptedCount > 0 ? (
        <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-info-border bg-info-tint px-5 py-4 text-info-ink sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">
            <span className="font-semibold">
              {acceptedCount} accepted application{acceptedCount === 1 ? '' : 's'}.
            </span>{' '}
            A landlord said yes. Confirm the booking to hold the room.
          </p>
          <Link to="/boarder/confirm-booking" className={buttonClasses({ size: 'sm' })}>
            Confirm your booking
          </Link>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <RentCard ledger={ledger} />
        <TenancyCard isLoading={tenancy.isLoading} data={tenancyData} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
        <MessagesCard
          isLoading={threads.isLoading}
          isError={threads.isError}
          rows={threads.data?.data ?? []}
        />
        <AnnouncementCard
          isLoading={announcements.isLoading}
          isError={announcements.isError}
          list={announcements.data?.data.announcements ?? []}
        />
      </div>
    </RoleShell>
  );
}
