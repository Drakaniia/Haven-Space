import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  REPORT_REASON_LABEL,
  listRoommateReports,
  resolveRoommateReport,
  unhideRoommateProfile,
  type RoommateReport,
} from '../../../roommates/roommates.api';
import { Button } from '../../../../shared/ui/Button';
import { ConfirmDialog } from '../../../../shared/ui/ConfirmDialog';
import { DataTable, type Column } from '../../../../shared/ui/DataTable';
import { StatusBadge } from '../../../../shared/ui/StatusBadge';
import { AdminSection } from '../AdminSection';
import { FilterChips, TableToolbar, resultCount } from '../AdminToolbar';
import { TableSkeleton, ToolbarSkeleton } from '../AdminSkeletons';
import { formatDate, type PushToast } from '../sections';

type View = 'open' | 'resolved';
type Pending =
  | { kind: 'hide' | 'dismiss'; report: RoommateReport }
  | { kind: 'unhide'; report: RoommateReport };

/**
 * Roommate Finder reports (issue #101 §10). Hiding a profile removes it from
 * discovery; dismissing closes the report. Both are written to the audit log.
 */
export function RoommateReportsSection({ token, push }: { token: string; push: PushToast }) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>('open');
  const [pending, setPending] = useState<Pending | null>(null);

  const reports = useQuery({
    queryKey: ['admin', 'roommate-reports', view],
    queryFn: () => listRoommateReports(token, view),
  });

  const act = useMutation({
    mutationFn: ({ kind, report }: Pending) =>
      kind === 'unhide'
        ? unhideRoommateProfile(token, report.reported_id)
        : resolveRoommateReport(token, report.id, kind),
    onSuccess: (_data, { kind }) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'roommate-reports'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      push({
        tone: 'success',
        message:
          kind === 'hide'
            ? 'Profile hidden from Roommate Finder.'
            : kind === 'unhide'
            ? 'Profile restored.'
            : 'Report dismissed.',
      });
      setPending(null);
    },
    onError: (error: Error) => {
      push({ tone: 'error', message: error.message || 'Could not update the report.' });
      setPending(null);
    },
  });

  const rows = reports.data?.data ?? [];
  const columns: Column<RoommateReport>[] = [
    {
      header: 'Reported profile',
      cell: row => (
        <div className="min-w-0">
          <p className="font-medium text-ink">{row.reported_display_name ?? row.reported_name}</p>
          <p className="text-xs text-muted">
            {row.reported_name}
            {row.reported_hidden_at ? ' · hidden' : ''}
          </p>
        </div>
      ),
    },
    { header: 'Reason', cell: row => REPORT_REASON_LABEL[row.reason] },
    {
      header: 'Details',
      cell: row => (
        <p className="max-w-xs whitespace-pre-line text-sm text-gray-ink">{row.details || '—'}</p>
      ),
    },
    { header: 'Reported by', cell: row => row.reporter_name },
    { header: 'Date', cell: row => formatDate(row.created_at) },
    {
      header: view === 'open' ? 'Actions' : 'Outcome',
      cell: row =>
        row.status === 'open' ? (
          <div className="flex flex-wrap gap-2">
            {row.reported_hidden_at ? null : (
              <Button
                size="sm"
                variant="danger"
                onClick={() => setPending({ kind: 'hide', report: row })}
              >
                Hide profile
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPending({ kind: 'dismiss', report: row })}
            >
              Dismiss
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              status={row.status === 'actioned' ? 'hidden' : 'cancelled'}
              label={row.status === 'actioned' ? 'Hidden' : 'Dismissed'}
            />
            {row.reported_hidden_at ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPending({ kind: 'unhide', report: row })}
              >
                Unhide
              </Button>
            ) : null}
          </div>
        ),
    },
  ];

  const name = pending ? pending.report.reported_display_name ?? pending.report.reported_name : '';
  const copy = {
    hide: {
      title: `Hide ${name}'s roommate profile?`,
      message:
        'They disappear from discovery and cannot receive new requests. Other open reports about them close too.',
      label: 'Hide profile',
    },
    dismiss: {
      title: 'Dismiss this report?',
      message: 'The profile stays visible.',
      label: 'Dismiss',
    },
    unhide: {
      title: `Restore ${name}'s roommate profile?`,
      message: 'It becomes discoverable again if they have it turned on.',
      label: 'Unhide',
    },
  }[pending?.kind ?? 'dismiss'];

  return (
    <AdminSection
      section="roommate-reports"
      toolbar={
        reports.isLoading ? (
          <ToolbarSkeleton />
        ) : (
          <TableToolbar count={resultCount(rows.length, rows.length, 'report', 'reports')}>
            <FilterChips<View>
              label="Report status"
              value={view}
              onChange={setView}
              options={[
                { value: 'open', label: 'Open' },
                { value: 'resolved', label: 'Resolved' },
              ]}
            />
          </TableToolbar>
        )
      }
      isLoading={reports.isLoading}
      error={reports.error}
      onRetry={() => void reports.refetch()}
      empty={!reports.isLoading && rows.length === 0}
      emptyTitle={view === 'open' ? 'No open roommate reports' : 'No resolved reports yet'}
      emptyIcon="flag"
      skeleton={<TableSkeleton />}
    >
      <DataTable rows={rows} columns={columns} keyFor={row => row.id} />
      <ConfirmDialog
        open={pending !== null}
        title={copy.title}
        message={copy.message}
        confirmLabel={copy.label}
        destructive={pending?.kind === 'hide'}
        busy={act.isPending}
        onConfirm={() => pending && act.mutate(pending)}
        onCancel={() => setPending(null)}
      />
    </AdminSection>
  );
}
