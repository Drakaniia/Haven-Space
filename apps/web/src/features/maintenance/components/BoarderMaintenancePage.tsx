import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/auth-context';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { ToastStack, useToasts } from '../../../shared/ui/Toast';
import { formatDateTime } from '../../payments/payments';
import { listMaintenance } from '../maintenance.api';
import {
  EMPTY_TEXT,
  EMPTY_TITLE,
  PRIORITY_LABELS,
  STATUS_LABELS,
  categoryLabel,
} from '../maintenance';
import { RequestDetailDrawer } from './RequestDetailDrawer';
import { RequestFormModal } from './RequestFormModal';

export function BoarderMaintenancePage({ initialRequestId }: { initialRequestId?: number }) {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const { toasts, push, dismiss } = useToasts();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<number | null>(initialRequestId ?? null);

  const query = useQuery({
    queryKey: ['maintenance', 'boarder', 'list'],
    queryFn: () => listMaintenance(token!, 'boarder'),
    enabled: Boolean(token),
  });
  const requests = query.data?.data ?? [];

  const newRequest = <Button onClick={() => setCreating(true)}>New Request</Button>;

  return (
    <>
      <PageHeader
        title="Maintenance"
        subtitle="Report repairs and follow their progress."
        actions={requests.length > 0 ? newRequest : undefined}
      />

      {query.isLoading ? <Skeleton className="h-32 w-full" /> : null}
      {query.isError ? <ErrorState message="Your requests could not be loaded." /> : null}
      {query.isSuccess && requests.length === 0 ? (
        <EmptyState title={EMPTY_TITLE} description={EMPTY_TEXT} action={newRequest} />
      ) : null}

      <ul className="space-y-3">
        {requests.map(request => (
          <li key={request.id}>
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-gray-ink">{request.reference}</p>
                  <h2 className="font-semibold text-ink">{request.title}</h2>
                  <p className="mt-0.5 text-sm text-gray-ink">
                    {categoryLabel(request)} · {PRIORITY_LABELS[request.priority]} ·{' '}
                    {formatDateTime(request.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusBadge status={request.status} label={STATUS_LABELS[request.status]} />
                  <Button size="sm" variant="outline" onClick={() => setOpenId(request.id)}>
                    View Details
                  </Button>
                </div>
              </div>
            </Card>
          </li>
        ))}
      </ul>

      <RequestFormModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={request => {
          setCreating(false);
          push({ tone: 'success', message: `Request ${request.reference} submitted` });
          void queryClient.invalidateQueries({ queryKey: ['maintenance', 'boarder'] });
        }}
      />
      {openId !== null ? (
        <RequestDetailDrawer
          role="boarder"
          requestId={openId}
          onClose={() => setOpenId(null)}
          onNotify={push}
        />
      ) : null}
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
