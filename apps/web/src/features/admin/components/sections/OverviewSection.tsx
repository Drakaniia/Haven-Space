import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { getApplications, getAuditLog, getProperties, getSummary } from '../../admin.api';
import { Card } from '../../../../shared/ui/Card';
import { AdminSection } from '../AdminSection';
import { OverviewSkeleton } from '../AdminSkeletons';
import { Figure, PeopleBreakdown, QueueRow, RecentActivity, type QueueItem } from './OverviewParts';

/**
 * The console's landing section, built around the one question an admin opens
 * it with: *what is waiting for me?*
 *
 * 1. **Needs attention** — every queue that requires an admin decision, with
 *    its real count, linking straight to the section (`?tab=`) where the
 *    decision is made. Queues with work sort to the top; empty ones stay listed
 *    (so "nothing waiting" is a visible fact, not an absence) but recede.
 * 2. **Platform** — supporting context: who is on the platform, listings and
 *    applications throughput, the fee in force.
 * 3. **Recent activity** — the last few audit entries, so an admin sees what
 *    colleagues already handled before acting.
 *
 * Every number is read from the API. Queries share their keys with the
 * sections they link to, so following a link opens on cached data.
 */
export function OverviewSection({ token }: { token: string }) {
  const summary = useQuery({
    queryKey: ['admin', 'summary'],
    queryFn: () => getSummary(token),
    enabled: Boolean(token),
  });
  const applications = useQuery({
    queryKey: ['admin', 'applications'],
    queryFn: () => getApplications(token),
    enabled: Boolean(token),
  });
  const properties = useQuery({
    queryKey: ['admin', 'properties'],
    queryFn: () => getProperties(token),
    enabled: Boolean(token),
  });
  const audit = useQuery({
    queryKey: ['admin', 'audit'],
    queryFn: () => getAuditLog(token),
    enabled: Boolean(token),
  });

  const counts = summary.data?.data.counts;
  const revenue = summary.data?.data.revenue;
  const appStats = applications.data?.data.stats;
  const propertyRows = properties.data?.data;
  const flagged = propertyRows?.filter(row => row.listing_moderation_status === 'flagged').length;
  // The properties endpoint returns the 100 newest listings, so a flagged count
  // read from it is only complete when the platform has no more than that.
  const flaggedPartial = Boolean(
    counts && propertyRows && counts.properties_total > propertyRows.length
  );

  const queues: QueueItem[] = counts
    ? [
        {
          key: 'verifications',
          tab: 'landlords',
          icon: 'shieldCheck',
          title: 'Landlord verifications',
          description: 'Landlords waiting for their documents to be reviewed.',
          count: counts.landlords_pending_verification,
          cta: 'Review documents',
        },
        {
          key: 'moderation',
          tab: 'properties',
          icon: 'buildingOffice',
          title: 'Listings awaiting review',
          description: 'New or edited listings that are not live until approved.',
          count: counts.properties_pending_moderation,
          cta: 'Moderate listings',
        },
        {
          key: 'flagged',
          tab: 'properties',
          icon: 'flag',
          title: 'Flagged listings',
          description: flaggedPartial
            ? 'Flagged among the 100 most recent listings.'
            : 'Listings an admin marked for a closer look.',
          count: flagged,
          loading: properties.isLoading,
          failed: Boolean(properties.error),
          cta: 'Open properties',
        },
        {
          key: 'applications',
          tab: 'applications',
          icon: 'application',
          title: 'Pending applications',
          description: 'Boarder applications no landlord has answered yet.',
          count: appStats?.pending,
          loading: applications.isLoading,
          failed: Boolean(applications.error),
          cta: 'View applications',
        },
      ]
    : [];

  // Work first, then the quiet queues, keeping the authored order within each.
  const ordered = [...queues].sort(
    (a, b) => Number((b.count ?? 0) > 0) - Number((a.count ?? 0) > 0)
  );
  const waiting = queues.reduce((total, item) => total + (item.count ?? 0), 0);
  const busyQueues = queues.filter(item => (item.count ?? 0) > 0).length;

  return (
    <AdminSection
      section="overview"
      isLoading={summary.isLoading}
      error={summary.error}
      onRetry={() => void summary.refetch()}
      empty={!counts}
      emptyTitle="No platform data yet"
      emptyDescription="The summary came back empty. Once people sign up and landlords list properties, their numbers appear here."
      emptyIcon="analytics"
      skeleton={<OverviewSkeleton />}
    >
      {counts ? (
        <div className="space-y-10">
          <section aria-labelledby="overview-attention">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="overview-attention" className="font-display text-xl font-medium text-ink">
                Needs attention
              </h2>
              <p className="text-sm text-gray-ink" aria-live="polite">
                {waiting > 0
                  ? `${waiting} waiting across ${busyQueues} ${
                      busyQueues === 1 ? 'queue' : 'queues'
                    }`
                  : 'All clear — nothing is waiting for a decision.'}
              </p>
            </div>
            <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-card">
              {ordered.map(item => (
                <li key={item.key}>
                  <QueueRow item={item} />
                </li>
              ))}
            </ul>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_1fr]">
            <section aria-labelledby="overview-platform">
              <Card className="h-full">
                <h2 id="overview-platform" className="font-display text-lg font-medium text-ink">
                  Platform
                </h2>

                <PeopleBreakdown
                  total={counts.users_total}
                  boarders={counts.users_boarder}
                  landlords={counts.users_landlord}
                  admins={counts.users_admin}
                />

                <dl className="mt-6 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border/70 bg-border/70 sm:grid-cols-3">
                  <Figure
                    label="Listings"
                    value={counts.properties_total}
                    sub={`${counts.properties_pending_moderation} awaiting review`}
                  />
                  <Figure
                    label="Applications"
                    value={counts.applications_total}
                    sub={
                      appStats
                        ? `${appStats.processed_rate_percent}% answered · ${appStats.approved} approved`
                        : applications.isLoading
                        ? 'Loading breakdown…'
                        : undefined
                    }
                  />
                  <Figure
                    label="Platform fee"
                    value={revenue ? `${revenue.platform_fee_percent}%` : '—'}
                    sub="Set in Settings"
                    to="settings"
                  />
                </dl>
              </Card>
            </section>

            <section aria-labelledby="overview-activity">
              <Card className="h-full">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="overview-activity" className="font-display text-lg font-medium text-ink">
                    Recent activity
                  </h2>
                  <Link
                    to="/admin"
                    search={{ tab: 'audit' }}
                    className="text-sm font-semibold text-primary hover:underline"
                  >
                    Full log
                  </Link>
                </div>
                <RecentActivity
                  isLoading={audit.isLoading}
                  error={audit.error}
                  entries={audit.data?.data.slice(0, 5) ?? []}
                />
              </Card>
            </section>
          </div>
        </div>
      ) : null}
    </AdminSection>
  );
}
