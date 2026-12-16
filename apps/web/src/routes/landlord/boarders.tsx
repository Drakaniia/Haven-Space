import { createFileRoute, Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import { Protected } from '../../features/auth/components/Protected';
import { RoleShell } from '../../shared/layout/RoleShell';
import { Button, buttonClasses } from '../../shared/ui/Button';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog';
import { EmptyState } from '../../shared/ui/EmptyState';
import { ErrorState } from '../../shared/ui/ErrorState';
import { Icon } from '../../shared/ui/Icon';
import { PageHeader } from '../../shared/ui/PageHeader';
import { Skeleton } from '../../shared/ui/Skeleton';
import { ToastStack, useToasts } from '../../shared/ui/Toast';
import {
  ApproveLeaveDialog,
  type ApproveLeaveDetails,
} from '../../features/tenancy/components/ApproveLeaveDialog';
import { ApiRequestError } from '../../shared/api/http';
import {
  addBoarder,
  approveLeaveRequest,
  getBoarders,
  removeBoarder,
  updateBoarder,
} from '../../features/landlord/landlord.api';
import { getProperties, getRooms } from '../../features/landlord/properties.api';
import { useAuth } from '../../features/auth/auth-context';
import { LANDLORD_NAV } from '../../shared/navigation/nav';
import {
  EMPTY_FORM,
  fullName,
  isLeaving,
  type BoarderForm,
  type StatusFilter,
} from '../../features/landlord/boarders';
import { BoarderFilters } from '../../features/landlord/components/BoarderFilters';
import { BoarderFormModal } from '../../features/landlord/components/BoarderFormModal';
import { BoardersTable } from '../../features/landlord/components/BoardersTable';
import type { LandlordBoarder } from '@haven-space/contracts/landlord';

export const Route = createFileRoute('/landlord/boarders')({
  component: () => (
    <Protected role="landlord">
      <BoardersPage />
    </Protected>
  ),
});

function BoardersPage() {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const { toasts, push, dismiss } = useToasts();
  const [propertyId, setPropertyId] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<BoarderForm>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<LandlordBoarder | null>(null);
  const [pendingApprove, setPendingApprove] = useState<LandlordBoarder | null>(null);
  const [approveError, setApproveError] = useState<string | null>(null);

  const properties = useQuery({
    queryKey: ['landlord-properties'],
    queryFn: () => getProperties(token!),
    enabled: Boolean(token),
  });

  const propertyList = properties.data?.data.properties ?? [];
  // Open on the first property instead of an empty "pick one" screen: most
  // landlords run a single house, and the selector stays one click away.
  const effectivePropertyId = propertyId || (propertyList[0] ? String(propertyList[0].id) : '');
  const propertyIdNumber = effectivePropertyId ? Number(effectivePropertyId) : null;

  const boarders = useQuery({
    queryKey: ['boarders', propertyIdNumber],
    queryFn: () => getBoarders(token!, propertyIdNumber!),
    enabled: Boolean(token && propertyIdNumber),
  });

  const rooms = useQuery({
    queryKey: ['landlord-rooms', propertyIdNumber],
    queryFn: () => getRooms(token!, propertyIdNumber!),
    enabled: Boolean(token && propertyIdNumber),
  });

  const availableRooms = (rooms.data?.data.rooms ?? []).filter(
    room => room.status !== 'occupied' || form.id
  );

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        property_id: propertyIdNumber,
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        email: form.email.trim(),
        room_id: Number(form.room_id),
        ...(form.move_in_date ? { move_in_date: form.move_in_date } : {}),
      };
      return form.id === null
        ? addBoarder(token!, payload)
        : updateBoarder(token!, { ...payload, id: form.id });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['boarders', propertyIdNumber] });
      setModalOpen(false);
      setForm(EMPTY_FORM);
      push({
        tone: 'success',
        message: form.id === null ? 'Boarder added.' : 'Boarder updated.',
      });
    },
    onError: err =>
      setError(err instanceof ApiRequestError ? err.message : 'Failed to save boarder.'),
  });

  const remove = useMutation({
    mutationFn: (id: number) => removeBoarder(token!, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['boarders', propertyIdNumber] });
      setPendingRemove(null);
      push({ tone: 'success', message: 'Boarder removed.' });
    },
    onError: err =>
      setError(err instanceof ApiRequestError ? err.message : 'Failed to remove boarder.'),
  });

  const approve = useMutation({
    // The dialog only confirms a balance once the landlord ticks the acknowledgement.
    mutationFn: (applicationId: number) =>
      approveLeaveRequest(token!, applicationId, (pendingApprove?.outstanding_amount ?? 0) > 0),
    onSuccess: () => {
      // Approval frees the room and changes occupancy, so refresh rooms too.
      void queryClient.invalidateQueries({ queryKey: ['boarders', propertyIdNumber] });
      void queryClient.invalidateQueries({ queryKey: ['landlord-rooms', propertyIdNumber] });
      void queryClient.invalidateQueries({ queryKey: ['landlord-properties'] });
      void queryClient.invalidateQueries({ queryKey: ['landlord-calendar'] });
      setPendingApprove(null);
      setApproveError(null);
      push({ tone: 'success', message: 'Leave request approved.' });
    },
    onError: err =>
      setApproveError(
        err instanceof ApiRequestError ? err.message : 'Failed to approve leave request.'
      ),
  });

  function openAdd() {
    setForm(EMPTY_FORM);
    setError(null);
    setModalOpen(true);
  }

  function openEdit(boarder: LandlordBoarder) {
    setForm({
      id: boarder.id,
      first_name: boarder.first_name,
      last_name: boarder.last_name,
      email: boarder.email ?? '',
      room_id: boarder.room_id ? String(boarder.room_id) : '',
      move_in_date: (boarder.move_in_date ?? '').slice(0, 10),
    });
    setError(null);
    setModalOpen(true);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    save.mutate();
  }

  const boarderList = boarders.data?.data.boarders ?? [];
  const pendingLeaveCount = boarderList.filter(
    row => row.leave_request_status === 'pending'
  ).length;
  const visibleRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return boarderList
      .filter(row => {
        if (statusFilter === 'staying' && isLeaving(row)) return false;
        if (statusFilter === 'leaving' && !isLeaving(row)) return false;
        if (!term) return true;
        return [fullName(row), row.email ?? '', row.room_title ?? '']
          .join(' ')
          .toLowerCase()
          .includes(term);
      })
      .sort(
        (a, b) =>
          Number(b.leave_request_status === 'pending') -
          Number(a.leave_request_status === 'pending')
      );
  }, [boarderList, search, statusFilter]);

  const propertyName = propertyList.find(property => property.id === propertyIdNumber)?.name ?? '';
  const noProperties = properties.isSuccess && propertyList.length === 0;
  const approveDetails: ApproveLeaveDetails | null = pendingApprove
    ? {
        applicationId: pendingApprove.application_id,
        boarderName: fullName(pendingApprove),
        propertyName,
        roomName: pendingApprove.room_title ?? '',
        leaveDate: pendingApprove.intended_leave_date ?? '',
        requestedOn: pendingApprove.leave_request_date,
        reason: pendingApprove.leave_request_reason,
        outstandingAmount: pendingApprove.outstanding_amount,
      }
    : null;

  return (
    <RoleShell nav={LANDLORD_NAV}>
      <ToastStack toasts={toasts} onDismiss={dismiss} />

      <PageHeader
        title="Boarders"
        subtitle="Everyone living in your property right now, their room and rent, and anyone on their way out."
        actions={
          propertyIdNumber ? (
            <Button onClick={openAdd}>
              <Icon name="plus" size={16} />
              Add boarder
            </Button>
          ) : null
        }
      />

      {error ? (
        <div className="mb-4">
          <ErrorState message={error} />
        </div>
      ) : null}

      {noProperties ? (
        <EmptyState
          icon="buildingOffice"
          title="No properties yet"
          description="Boarders live in a property's rooms. Add a property and its rooms first, then add or invite boarders here."
          action={
            <Link to="/landlord/properties" className={buttonClasses({ variant: 'outline' })}>
              Go to properties
            </Link>
          }
        />
      ) : (
        <>
          <BoarderFilters
            effectivePropertyId={effectivePropertyId}
            setPropertyId={setPropertyId}
            propertyList={propertyList}
            search={search}
            setSearch={setSearch}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
          />

          {pendingLeaveCount > 0 ? (
            <p className="mb-4 flex items-center gap-2.5 rounded-2xl border border-warning-border bg-warning-tint px-4 py-3 text-sm font-medium text-warning-ink">
              <Icon name="clock" size={16} className="shrink-0" />
              {pendingLeaveCount === 1
                ? '1 leave request is waiting for your approval. It is listed first.'
                : `${pendingLeaveCount} leave requests are waiting for your approval. They are listed first.`}
            </p>
          ) : null}

          {!propertyIdNumber || boarders.isLoading ? (
            <div className="rounded-2xl border border-border/80 bg-surface p-5 shadow-card">
              {[0, 1, 2, 3].map(index => (
                <div key={index} className="flex items-center gap-3 py-2.5">
                  <Skeleton className="h-8 w-8 rounded-full" />
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="ml-auto h-4 w-24" />
                </div>
              ))}
            </div>
          ) : boarders.error ? (
            <ErrorState
              message={boarders.error.message}
              action={
                <Button variant="outline" size="sm" onClick={() => void boarders.refetch()}>
                  Try again
                </Button>
              }
            />
          ) : boarderList.length === 0 ? (
            <EmptyState
              icon="users"
              title={`No boarders in ${propertyName || 'this property'} yet`}
              description="Add someone who already lives here, or accept an application and they will appear once the tenancy is confirmed."
              action={
                <Button onClick={openAdd}>
                  <Icon name="plus" size={16} />
                  Add boarder
                </Button>
              }
            />
          ) : visibleRows.length === 0 ? (
            <EmptyState
              icon="search"
              title="No boarders match"
              description="Nobody here fits that search or status. Clear the search or switch back to All."
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('all');
                  }}
                >
                  Show everyone
                </Button>
              }
            />
          ) : (
            <>
              <BoardersTable
                visibleRows={visibleRows}
                setApproveError={setApproveError}
                setPendingApprove={setPendingApprove}
                openEdit={openEdit}
                setPendingRemove={setPendingRemove}
              />
              <p className="mt-3 text-sm text-gray-ink">
                Showing {visibleRows.length} of {boarderList.length}{' '}
                {boarderList.length === 1 ? 'boarder' : 'boarders'}
              </p>
            </>
          )}
        </>
      )}

      <BoarderFormModal
        modalOpen={modalOpen}
        setModalOpen={setModalOpen}
        form={form}
        setForm={setForm}
        handleSubmit={handleSubmit}
        availableRooms={availableRooms}
        rooms={rooms}
        save={save}
      />

      <ApproveLeaveDialog
        details={approveDetails}
        busy={approve.isPending}
        error={approveError}
        onConfirm={() => {
          if (pendingApprove) approve.mutate(pendingApprove.application_id);
        }}
        onCancel={() => {
          setPendingApprove(null);
          setApproveError(null);
        }}
      />

      {/* Removing a boarder destroys tenure data, so it confirms — the pattern
          `LandlordRoomList` already uses for room deletes (R22). */}
      <ConfirmDialog
        open={pendingRemove !== null}
        title="Remove boarder"
        message={
          <>
            Remove <strong>{pendingRemove ? fullName(pendingRemove) : ''}</strong> from{' '}
            {propertyName || 'this property'}? This cannot be undone.
          </>
        }
        confirmLabel="Remove boarder"
        busy={remove.isPending}
        onConfirm={() => {
          if (pendingRemove) remove.mutate(pendingRemove.id);
        }}
        onCancel={() => setPendingRemove(null)}
      />
    </RoleShell>
  );
}
