import type { AdminPropertyRow } from '@haven-space/contracts/admin';
import { Button } from '../../../../shared/ui/Button';
import { FilterChips, matchesQuery } from '../AdminToolbar';
import { BULK_SELECT_CLASSES } from '../BulkActionBar';

export type ModerationFilter = 'all' | 'pending_review' | 'published' | 'flagged' | 'rejected';

/** The moderation status each action produces, so a card never offers a no-op. */
const ACTION_RESULT: Record<string, string> = {
  publish: 'published',
  reject: 'rejected',
  flag: 'flagged',
};

export function filterModerationRows(
  rows: AdminPropertyRow[],
  moderation: ModerationFilter,
  query: string
) {
  return rows.filter(
    row =>
      (moderation === 'all' || row.listing_moderation_status === moderation) &&
      matchesQuery(
        query,
        row.title,
        `${row.landlord_first} ${row.landlord_last}`,
        row.landlord_email,
        row.address,
        row.city,
        row.province
      )
  );
}

export function PropertyModerationActions({
  row,
  busy,
  selectMode,
  requestAction,
}: {
  row: AdminPropertyRow;
  busy: boolean;
  selectMode: boolean;
  requestAction: (row: AdminPropertyRow, action: string) => void;
}) {
  const offers = (action: string) => ACTION_RESULT[action] !== row.listing_moderation_status;
  return (
    <>
      {offers('publish') ? (
        <Button
          variant="ghost"
          size="sm"
          disabled={busy || selectMode}
          aria-label={`Publish ${row.title}`}
          onClick={() => requestAction(row, 'publish')}
        >
          Publish
        </Button>
      ) : null}
      {offers('reject') ? (
        <Button
          variant="dangerGhost"
          size="sm"
          disabled={busy || selectMode}
          aria-label={`Reject ${row.title}`}
          onClick={() => requestAction(row, 'reject')}
        >
          Reject
        </Button>
      ) : null}
      {offers('flag') ? (
        <Button
          variant="warningGhost"
          size="sm"
          disabled={busy || selectMode}
          aria-label={`Flag ${row.title}`}
          onClick={() => requestAction(row, 'flag')}
        >
          Flag
        </Button>
      ) : null}
    </>
  );
}

export function ModerationFilterChips({
  moderation,
  setModeration,
  moderationCounts,
}: {
  moderation: ModerationFilter;
  setModeration: (value: ModerationFilter) => void;
  moderationCounts: Record<string, number>;
}) {
  return (
    <FilterChips<ModerationFilter>
      label="Filter by moderation status"
      value={moderation}
      onChange={setModeration}
      options={[
        { value: 'all', label: 'All' },
        {
          value: 'pending_review',
          label: 'Pending review',
          count: moderationCounts.pending_review ?? 0,
        },
        { value: 'published', label: 'Published', count: moderationCounts.published ?? 0 },
        { value: 'flagged', label: 'Flagged', count: moderationCounts.flagged ?? 0 },
        { value: 'rejected', label: 'Rejected', count: moderationCounts.rejected ?? 0 },
      ]}
    />
  );
}

export function BulkPropertyActionSelect({
  bulkAction,
  setBulkAction,
}: {
  bulkAction: string;
  setBulkAction: (action: string) => void;
}) {
  return (
    <select
      aria-label="Bulk property action"
      value={bulkAction}
      onChange={event => setBulkAction(event.target.value)}
      className={BULK_SELECT_CLASSES}
    >
      <option value="publish">publish</option>
      <option value="reject">reject</option>
      <option value="flag">flag</option>
    </select>
  );
}
