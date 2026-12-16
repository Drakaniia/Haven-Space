import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Protected } from '../../features/auth/components/Protected';
import { DetailList } from '../../features/boarder/components/DetailList';
import { RoleShell } from '../../shared/layout/RoleShell';
import { Button } from '../../shared/ui/Button';
import { EmptyState } from '../../shared/ui/EmptyState';
import { ErrorState } from '../../shared/ui/ErrorState';
import { Field, TextArea, TextInput } from '../../shared/ui/Field';
import { Modal } from '../../shared/ui/Modal';
import { Skeleton } from '../../shared/ui/Skeleton';
import { StatusBadge } from '../../shared/ui/StatusBadge';
import { RequireTenancy } from '../../features/boarder/components/FeatureGate';
import { ToastStack, useToasts } from '../../shared/ui/Toast';
import { ApiRequestError } from '../../shared/api/http';
import { getTenancy, leaveNow, leaveRequest } from '../../features/boarder/boarder.api';
import { useAuth } from '../../features/auth/auth-context';
import { formatPaymentDate, formatPeso, manilaToday } from '../../features/payments/payments';
import { BOARDER_STATUS_KEY, useBoarderNav } from '../../features/boarder/use-boarder-nav';
import { TenancyLayout } from '../../features/tenancy/components/TenancyLayout';
import {
  ApprovedLeaveState,
  PendingLeaveState,
} from '../../features/tenancy/components/TenancyLeaveStates';

export const Route = createFileRoute('/boarder/tenancy')({
  component: () => (
    <Protected role="boarder">
      <TenancyPage />
    </Protected>
  ),
});

function TenancyPage() {
  const { token } = useAuth();
  const nav = useBoarderNav();
  const queryClient = useQueryClient();
  const { toasts, push, dismiss } = useToasts();
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [leaveDate, setLeaveDate] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [leaveNowOpen, setLeaveNowOpen] = useState(false);
  const [leaveNowError, setLeaveNowError] = useState<string | null>(null);
  const [leftProperty, setLeftProperty] = useState<string | null>(null);

  const tenancy = useQuery({
    queryKey: ['tenancy'],
    queryFn: () => getTenancy(token!),
    enabled: Boolean(token),
  });

  const data = tenancy.data?.data;
  const leaveStatus =
    typeof data?.leave_request_status === 'string' ? data.leave_request_status : 'none';
  // What is owed through today/the leave date is shown up front; the landlord sees
  // it too when reviewing the request.
  const outstanding = Number(data?.outstanding_balance ?? 0);

  const leave = useMutation({
    mutationFn: () =>
      leaveRequest(token!, {
        reason: reason.trim(),
        leave_date: leaveDate,
        message: message.trim(),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tenancy'] });
      setLeaveOpen(false);
      setReason('');
      setLeaveDate('');
      setMessage('');
      push({ tone: 'success', message: 'Leave request submitted.' });
    },
    onError: err =>
      setError(err instanceof ApiRequestError ? err.message : 'Failed to submit leave request.'),
  });

  const leaveNowMutation = useMutation({
    mutationFn: () => leaveNow(token!, Number(data?.application_id)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tenancy'] });
      void queryClient.invalidateQueries({ queryKey: [BOARDER_STATUS_KEY] });
      setLeaveNowOpen(false);
      setLeaveNowError(null);
      setLeftProperty(String(data?.property_name ?? 'your property'));
      push({ tone: 'success', message: "You've moved out. Your tenancy has ended." });
    },
    onError: err =>
      setLeaveNowError(err instanceof ApiRequestError ? err.message : 'Failed to leave now.'),
  });

  function handleLeaveSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    leave.mutate();
  }

  function closeLeaveNow() {
    if (!leaveNowMutation.isPending) {
      setLeaveNowOpen(false);
      setLeaveNowError(null);
    }
  }

  const today = manilaToday();

  return (
    <RoleShell nav={nav}>
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      {leftProperty !== null ? (
        <div className="max-w-2xl">
          <EmptyState
            icon="home"
            title="No active tenancy"
            description={`You've moved out. Your tenancy at ${leftProperty} has ended.`}
          />
        </div>
      ) : (
        <RequireTenancy>
          {tenancy.isLoading ? (
            <div aria-busy="true">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-3 h-9 w-2/3" />
              <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                <Skeleton className="h-60 w-full rounded-2xl" />
                <Skeleton className="h-60 w-full rounded-2xl" />
              </div>
            </div>
          ) : tenancy.error ? (
            <ErrorState
              message={tenancy.error.message}
              action={
                <Button variant="outline" size="sm" onClick={() => void tenancy.refetch()}>
                  Try again
                </Button>
              }
            />
          ) : !data ? (
            <EmptyState
              icon="document"
              title="No active tenancy"
              description="Once your booking is confirmed, your tenancy details appear here."
            />
          ) : leaveStatus === 'pending' ? (
            <PendingLeaveState data={data} />
          ) : leaveStatus === 'approved' ? (
            <ApprovedLeaveState
              data={data}
              onLeaveNow={() => {
                setLeaveNowError(null);
                setLeaveNowOpen(true);
              }}
            />
          ) : (
            <TenancyLayout
              data={data}
              badge={<StatusBadge status="active" label="Active tenancy" />}
              extraDetails={[]}
            >
              <p className="kicker">Your stay</p>
              <h2 className="mt-0.5 font-display text-xl font-medium tracking-[-0.01em] text-ink">
                Planning to move out?
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-gray-ink">
                Send your landlord a leave request with your intended date. Your room stays yours
                until they approve it.
              </p>
              {outstanding > 0 ? (
                <p className="mt-3 rounded-xl border border-warning-border bg-warning-tint px-3 py-2 text-sm text-warning-ink">
                  Unsettled balance: {formatPeso(outstanding)}. You can still request to leave; your
                  landlord will see this balance when they review it.
                </p>
              ) : null}
              <div className="mt-5">
                {/* `outline` variant, not a hand-rolled className: Tailwind resolves conflicting
                    classes by stylesheet order, so the default `primary` variant's `text-white` beat
                    this override's `text-primary` — white text on the white panel, legible only on
                    hover. Colour belongs to the variant. */}
                <Button variant="outline" onClick={() => setLeaveOpen(true)}>
                  Request to leave
                </Button>
              </div>
            </TenancyLayout>
          )}

          <Modal open={leaveOpen} title="Request to leave" onClose={() => setLeaveOpen(false)}>
            <form className="flex flex-col gap-4" onSubmit={handleLeaveSubmit}>
              <p className="text-sm text-gray-ink">
                Your landlord reviews this request. You&apos;ll be notified when they respond.
              </p>
              <Field label="Reason" htmlFor="reason">
                <TextInput
                  id="reason"
                  placeholder="e.g., Moving to a new city"
                  required
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                />
              </Field>
              <Field label="Leave date" htmlFor="leaveDate">
                <TextInput
                  id="leaveDate"
                  type="date"
                  required
                  min={today}
                  value={leaveDate}
                  onChange={e => setLeaveDate(e.target.value)}
                />
              </Field>
              <Field label="Message" htmlFor="leaveMessage">
                <TextArea
                  id="leaveMessage"
                  rows={3}
                  placeholder="Anything the landlord should know…"
                  required
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                />
              </Field>
              {outstanding > 0 ? (
                <p className="rounded-xl border border-warning-border bg-warning-tint px-3 py-2 text-sm text-warning-ink">
                  You have an unsettled balance of ₱{outstanding.toLocaleString()}. Your landlord
                  will see it when reviewing this request. Rent for after your leave date is
                  cancelled once they approve.
                </p>
              ) : null}
              {error ? <ErrorState message={error} /> : null}
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <Button type="button" variant="ghost" onClick={() => setLeaveOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={leave.isPending}>
                  {leave.isPending ? 'Submitting…' : 'Submit request'}
                </Button>
              </div>
            </form>
          </Modal>

          <Modal open={leaveNowOpen} title="Leave now?" onClose={closeLeaveNow}>
            {data ? (
              <div className="flex flex-col gap-4">
                <p className="text-sm text-gray-ink">
                  This ends your tenancy at {String(data.property_name ?? 'your property')} today,{' '}
                  {formatPaymentDate(today)}. The room was already released when your leave was
                  approved. Your landlord will be notified.
                </p>
                <DetailList
                  items={[
                    {
                      label: 'Approved leave date',
                      value: formatPaymentDate(String(data.intended_leave_date ?? '')),
                    },
                    { label: 'Move-out date', value: formatPaymentDate(today) },
                    { label: 'Room', value: String(data.room_number ?? data.room_title ?? '—') },
                  ]}
                />
                <p className="text-sm font-medium text-error-ink">This cannot be undone.</p>
                {leaveNowError ? <ErrorState message={leaveNowError} /> : null}
                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                  <Button
                    variant="ghost"
                    onClick={closeLeaveNow}
                    disabled={leaveNowMutation.isPending}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() => leaveNowMutation.mutate()}
                    disabled={leaveNowMutation.isPending}
                  >
                    {leaveNowMutation.isPending ? 'Leaving…' : 'Leave now'}
                  </Button>
                </div>
              </div>
            ) : null}
          </Modal>
        </RequireTenancy>
      )}
    </RoleShell>
  );
}
