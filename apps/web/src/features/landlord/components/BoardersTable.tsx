import { MessageButton } from '../../messages/components/MessageButton';
import { Button } from '../../../shared/ui/Button';
import { DataTable } from '../../../shared/ui/DataTable';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { formatPaymentDate, formatPeso } from '../../payments/payments';
import { fullName, initials } from '../boarders';
import type { LandlordBoarder } from '@haven-space/contracts/landlord';

export function BoardersTable({
  visibleRows,
  setApproveError,
  setPendingApprove,
  openEdit,
  setPendingRemove,
}: {
  visibleRows: LandlordBoarder[];
  setApproveError: (error: string | null) => void;
  setPendingApprove: (row: LandlordBoarder) => void;
  openEdit: (row: LandlordBoarder) => void;
  setPendingRemove: (row: LandlordBoarder) => void;
}) {
  return (
    <DataTable<LandlordBoarder>
      rows={visibleRows}
      keyFor={row => row.id}
      columns={[
        {
          header: 'Boarder',
          cell: row => (
            <div className="flex min-w-[12rem] items-center gap-3">
              <span
                aria-hidden="true"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-subtle text-[11px] font-semibold text-gray-ink"
              >
                {initials(row)}
              </span>
              <div className="min-w-0">
                <p className="truncate font-semibold text-ink">{fullName(row)}</p>
                <p className="truncate text-xs text-gray-ink">{row.email ?? 'No email'}</p>
              </div>
            </div>
          ),
        },
        { header: 'Room', cell: row => row.room_title ?? '—' },
        {
          header: 'Rent',
          cell: row => (
            <span className="whitespace-nowrap font-semibold text-ink">{formatPeso(row.rent)}</span>
          ),
        },
        {
          header: 'Moved in',
          cell: row => (
            <span className="whitespace-nowrap text-gray-ink">
              {row.move_in_date ? formatPaymentDate(row.move_in_date) : '—'}
            </span>
          ),
        },
        {
          header: 'Status',
          cell: row => {
            if (row.leave_request_status === 'pending') {
              return (
                <div>
                  <StatusBadge status="pending" label="Leave requested" />
                  {row.intended_leave_date ? (
                    <p className="mt-1 text-xs text-gray-ink">
                      Leaves {formatPaymentDate(row.intended_leave_date)}
                    </p>
                  ) : null}
                  {/* The balance owed through the leave date is visible
                                before the landlord clicks Approve. */}
                  {row.outstanding_amount > 0 ? (
                    <p className="mt-1 text-xs font-semibold text-warning-ink">
                      {formatPeso(row.outstanding_amount)} due
                    </p>
                  ) : null}
                </div>
              );
            }
            if (row.leave_request_status === 'approved') {
              return (
                <div>
                  <StatusBadge status="approved" label="Leaving approved" />
                  {row.intended_leave_date ? (
                    <p className="mt-1 text-xs text-gray-ink">
                      Leaves {formatPaymentDate(row.intended_leave_date)}
                    </p>
                  ) : null}
                  {row.approved_by_name ? (
                    <p className="mt-1 text-xs text-gray-ink">
                      Approved by {row.approved_by_name} on {formatPaymentDate(row.approved_at)}
                    </p>
                  ) : null}
                </div>
              );
            }
            return <StatusBadge status="active" />;
          },
        },
        {
          header: 'Actions',
          cell: row => {
            const isPendingLeave = row.leave_request_status === 'pending';
            const isApprovedLeave = row.leave_request_status === 'approved';
            return (
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {isPendingLeave ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setApproveError(null);
                      setPendingApprove(row);
                    }}
                  >
                    Approve
                  </Button>
                ) : null}
                {/* `row.id` is the boarder's user id (the application's own id
                              is `application_id`), which is exactly what a thread needs
                              (F7 correction, R17). */}
                <MessageButton role="landlord" counterpartId={row.id} />
                {isApprovedLeave ? null : (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => openEdit(row)}>
                      Edit
                    </Button>
                    <Button variant="dangerGhost" size="sm" onClick={() => setPendingRemove(row)}>
                      Remove
                    </Button>
                  </>
                )}
              </div>
            );
          },
        },
      ]}
    />
  );
}
