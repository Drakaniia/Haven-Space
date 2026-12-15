import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { RequireTenancy } from '../../features/boarder/components/FeatureGate';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { Card } from '../../shared/ui/Card';
import { EmptyState } from '../../shared/ui/EmptyState';
import { ErrorState } from '../../shared/ui/ErrorState';
import { Icon } from '../../shared/ui/Icon';
import { Modal } from '../../shared/ui/Modal';
import { Spinner } from '../../shared/ui/Spinner';
import { getBoarderAnnouncements, viewAnnouncement } from '../../features/boarder/boarder.api';
import { useAuth } from '../../features/auth/auth-context';
import { useBoarderNav } from '../../features/boarder/use-boarder-nav';
import type { Announcement } from '@haven-space/contracts/landlord';

export const Route = createFileRoute('/boarder/announcements')({
  component: () => (
    <Protected role="boarder">
      <AnnouncementsPage />
    </Protected>
  ),
});

function AnnouncementsPage() {
  const { token } = useAuth();
  const nav = useBoarderNav();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Announcement | null>(null);
  // shortcut: per-user read state is session-local until an announcement_views table is added.
  const [viewedIds, setViewedIds] = useState<Set<number>>(() => new Set());

  const announcements = useQuery({
    queryKey: ['announcements'],
    queryFn: () => getBoarderAnnouncements(token!),
    enabled: Boolean(token),
  });

  const view = useMutation({
    mutationFn: (id: number) => viewAnnouncement(token!, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['announcements'] });
    },
  });

  function open(announcement: Announcement) {
    setSelected(announcement);
    setViewedIds(prev => new Set(prev).add(announcement.id));
    if (!announcement.is_viewed && !viewedIds.has(announcement.id)) view.mutate(announcement.id);
  }

  const list = announcements.data?.data.announcements ?? [];

  return (
    <RoleShell nav={nav}>
      <RequireTenancy>
        <div className="mb-6 flex items-center gap-3">
          <Icon name="announcement" size={28} />
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink">Announcements</h1>
          </div>
        </div>
        {announcements.isLoading ? (
          <Spinner />
        ) : announcements.error ? (
          <ErrorState message={announcements.error.message} />
        ) : list.length === 0 ? (
          <EmptyState
            title="No announcements"
            description="Announcements from your landlord appear here."
          />
        ) : (
          <div className="flex flex-col gap-3">
            {list.map(announcement => (
              <button
                key={announcement.id}
                type="button"
                onClick={() => open(announcement)}
                className="rounded-xl border border-border bg-surface p-5 text-left shadow-card transition-shadow hover:shadow-pop"
              >
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-semibold">{announcement.title}</h2>
                  <div className="flex items-center gap-2">
                    {announcement.priority === 'high' ? (
                      <span className="rounded-full bg-error-tint px-2 py-0.5 text-xs text-error-ink">
                        High priority
                      </span>
                    ) : null}
                    {!announcement.is_viewed && !viewedIds.has(announcement.id) ? (
                      <span
                        className="h-2 w-2 rounded-full bg-primary-strong"
                        aria-label="Unread"
                      />
                    ) : null}
                  </div>
                </div>
                <p className="mt-1 text-sm text-gray-ink">{announcement.category}</p>
                <p className="mt-2 line-clamp-2 text-sm">
                  {announcement.description ?? announcement.body}
                </p>
              </button>
            ))}
          </div>
        )}

        <Modal
          open={Boolean(selected)}
          title={selected?.title ?? ''}
          onClose={() => setSelected(null)}
        >
          {selected ? (
            <div>
              <p className="text-sm text-gray-ink">
                {selected.category} · {new Date(selected.created_at).toLocaleDateString()}
              </p>
              <p className="mt-3 whitespace-pre-line">{selected.description ?? selected.body}</p>
            </div>
          ) : null}
        </Modal>
      </RequireTenancy>
    </RoleShell>
  );
}
