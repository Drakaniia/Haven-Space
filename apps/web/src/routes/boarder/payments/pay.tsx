import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Timeline } from '../../../features/boarder/components/Timeline';
import { Button, buttonClasses } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Field, TextArea, TextInput } from '../../../shared/ui/Field';
import { Icon } from '../../../shared/ui/Icon';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { ApiRequestError } from '../../../shared/api/http';
import {
  getBoarderCharge,
  submitBoarderPayment,
  uploadPaymentProof,
} from '../../../features/payments/payments.api';
import { useAuth } from '../../../features/auth/auth-context';
import {
  PAYMENTS_ERROR_HINT,
  formatPaymentDate,
  formatPeso,
  isChargeOpen,
  latestSubmission,
  paymentMethodLabel,
  paymentStatusMeta,
} from '../../../features/payments/payments';
import { prepareReceiptImage } from '../../../features/payments/receipt-image';
import {
  ChargeSummary,
  ChooseCharge,
  submissionRef,
} from '../../../features/payments/components/PayChargeParts';
import {
  FormStep,
  methodGroupsFor,
  ReceiptPicker,
} from '../../../features/payments/components/PayFormParts';
import { setPendingToast } from '../../../shared/ui/pending-toast';

export const Route = createFileRoute('/boarder/payments/pay')({
  validateSearch: (search: Record<string, unknown>): { chargeId?: number } => {
    const parsed = Number.parseInt(String(search.chargeId ?? ''), 10);

    return Number.isFinite(parsed) && parsed > 0 ? { chargeId: parsed } : {};
  },
  // The shell lives in `boarder/payments.tsx` (spec `payments-page-regressions`).
  component: SubmitPaymentPage,
});

function SubmitPaymentPage() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { chargeId } = Route.useSearch();
  const [pickedMethod, setMethod] = useState('gcash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [receipt, setReceipt] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  const charge = useQuery({
    queryKey: ['boarder-charge', chargeId],
    queryFn: () => getBoarderCharge(token!, chargeId!),
    enabled: Boolean(token && chargeId),
  });
  const methodGroups = methodGroupsFor(charge.data?.data.collection_mode ?? 'both');
  const allowedMethods: string[] = methodGroups.flatMap(group =>
    group.methods.map(option => option.value)
  );
  // A cash-only bill starts on cash: the default online pick is not offered there.
  const method = allowedMethods.includes(pickedMethod) ? pickedMethod : allowedMethods[0];
  const isCash = method === 'cash';

  const submit = useMutation({
    mutationFn: async () => {
      if (!chargeId) {
        throw new Error('No charge selected');
      }

      if (!isCash && !reference.trim()) {
        throw new Error('Enter the reference number from your GCash, bank, or card receipt.');
      }

      let proofUrl: string | null = null;

      // Cash is face to face, so any picked screenshot is ignored.
      if (receipt && !isCash) {
        const uploaded = await uploadPaymentProof(
          token!,
          chargeId,
          await prepareReceiptImage(receipt)
        );
        proofUrl = uploaded.data.proof_url;
      }

      return await submitBoarderPayment(token!, chargeId, {
        payment_method: method,
        reference_number: isCash ? '' : reference.trim(),
        proof_url: proofUrl,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['boarder-payments'] });
      await queryClient.invalidateQueries({ queryKey: ['boarder-charge', chargeId] });
      setPendingToast('success', 'Payment submitted. Your landlord will verify it.');
      void navigate({ to: '/boarder/payments' });
    },
    onError: err =>
      setError(
        err instanceof ApiRequestError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Could not submit this payment.'
      ),
  });

  const detail = charge.data?.data;

  return (
    <>
      <PageHeader
        title="Submit a payment"
        subtitle="Tell your landlord how you paid. They'll verify it and mark the charge as paid."
        icon="payment"
        actions={
          <Link to="/boarder/payments" className={buttonClasses({ variant: 'outline' })}>
            Back to payments
          </Link>
        }
      />

      {!chargeId ? (
        <ChooseCharge />
      ) : charge.isLoading ? (
        <div
          aria-busy="true"
          className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"
        >
          <Skeleton className="h-72 w-full rounded-2xl" />
          <Skeleton className="h-96 w-full rounded-2xl" />
        </div>
      ) : charge.error ? (
        <ErrorState
          message={charge.error.message}
          hint={PAYMENTS_ERROR_HINT}
          action={
            <Button variant="outline" onClick={() => void charge.refetch()}>
              Try again
            </Button>
          }
        />
      ) : !detail ? (
        <EmptyState
          icon="payment"
          title="Charge not found"
          description="It may have been removed or settled. Your ledger has the latest."
          action={
            <Link to="/boarder/payments" className={buttonClasses({ variant: 'outline' })}>
              Back to payments
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="lg:sticky lg:top-24">
            <ChargeSummary detail={detail} />
          </div>

          {!isChargeOpen(detail) ? (
            <Card padding="p-6">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success-tint text-success-ink">
                  <Icon name="check" size={20} />
                </span>
                <div>
                  <p className="font-display text-xl font-medium text-ink">Nothing left to pay</p>
                  <p className="mt-1 text-sm text-gray-ink">
                    This charge is {paymentStatusMeta(detail).label.toLowerCase()}.
                  </p>
                </div>
              </div>
            </Card>
          ) : latestSubmission(detail)?.status === 'pending' ? (
            <Card padding="p-6">
              <p className="kicker">Payment sent</p>
              <p className="mt-0.5 font-display text-[1.5rem] font-medium tracking-[-0.015em] text-ink">
                Awaiting verification
              </p>
              <p className="mt-1 text-sm text-gray-ink">
                You submitted {formatPeso(detail.total_due)} on{' '}
                {formatPaymentDate(latestSubmission(detail)?.created_at)}. Your landlord will
                confirm it shortly.
              </p>
              <div className="mt-6">
                <Timeline
                  label="Payment progress"
                  steps={[
                    {
                      key: 'sent',
                      title: 'Proof sent',
                      description: `${paymentMethodLabel(
                        latestSubmission(detail)?.payment_method
                      )} · ${
                        latestSubmission(detail) ? submissionRef(latestSubmission(detail)!) : '—'
                      }`,
                      state: 'done',
                    },
                    {
                      key: 'verify',
                      title: 'Landlord verifies',
                      description:
                        latestSubmission(detail)?.payment_method === 'cash'
                          ? 'They approve it once they confirm they received your cash.'
                          : 'They check the amount and reference against their records.',
                      state: 'current',
                    },
                    {
                      key: 'paid',
                      title: 'Marked as paid',
                      description: 'The charge moves to Paid in your ledger.',
                      state: 'upcoming',
                    },
                  ]}
                />
              </div>
            </Card>
          ) : (
            <Card padding="p-6">
              {latestSubmission(detail)?.status === 'rejected' ? (
                <div className="mb-6 rounded-xl border border-error-border bg-error-tint px-4 py-3 text-sm text-error-ink">
                  <p className="font-semibold">Your last submission was rejected.</p>
                  <p className="mt-0.5">
                    {latestSubmission(detail)?.rejection_reason || 'No reason was given.'} Check the
                    details and send it again.
                  </p>
                </div>
              ) : null}
              {error ? (
                <div className="mb-6">
                  <ErrorState message={error} />
                </div>
              ) : null}
              <form
                className="flex flex-col gap-6"
                onSubmit={event => {
                  event.preventDefault();
                  setError(null);
                  submit.mutate();
                }}
              >
                <FormStep number={1} title="How did you pay?">
                  {methodGroups.map(group => (
                    <div key={group.key}>
                      <p className="text-sm font-semibold text-ink">{group.title}</p>
                      <p className="mb-2 text-xs text-gray-ink">{group.hint}</p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {group.methods.map(option => {
                          const checked = method === option.value;
                          return (
                            <label
                              key={option.value}
                              className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold transition-colors focus-within:ring-4 focus-within:ring-primary/15 ${
                                checked
                                  ? 'border-primary bg-mint text-primary-dark'
                                  : 'border-border-strong bg-surface text-ink hover:border-primary/50'
                              }`}
                            >
                              <input
                                type="radio"
                                name="payment_method"
                                value={option.value}
                                checked={checked}
                                onChange={() => setMethod(option.value)}
                                className="h-4 w-4 accent-primary"
                              />
                              {option.label}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </FormStep>

                <FormStep
                  number={2}
                  title="Payment details"
                  description={
                    isCash
                      ? 'No reference number or screenshot needed. Your landlord approves it once they confirm they received the cash.'
                      : 'The reference lets your landlord match your payment quickly.'
                  }
                >
                  {isCash ? null : (
                    <>
                      <Field label="Reference number" htmlFor="reference_number" error={null}>
                        <TextInput
                          id="reference_number"
                          required
                          value={reference}
                          onChange={event => setReference(event.target.value)}
                          placeholder="GCash / bank reference"
                        />
                      </Field>
                      <div>
                        <p className="mb-1.5 text-sm font-semibold text-ink">
                          Screenshot (optional)
                        </p>
                        <ReceiptPicker file={receipt} onChange={setReceipt} />
                      </div>
                    </>
                  )}
                  <Field label="Notes (optional)" htmlFor="notes">
                    <TextArea
                      id="notes"
                      rows={3}
                      value={notes}
                      onChange={event => setNotes(event.target.value)}
                      placeholder="Anything your landlord should know."
                    />
                  </Field>
                </FormStep>

                <FormStep number={3} title="Review and send">
                  <dl className="tabular flex flex-col divide-y divide-border/80 rounded-xl bg-cream px-4 text-sm">
                    <div className="flex justify-between gap-3 py-2.5">
                      <dt className="text-gray-ink">Amount</dt>
                      <dd className="font-semibold text-ink">{formatPeso(detail.total_due)}</dd>
                    </div>
                    <div className="flex justify-between gap-3 py-2.5">
                      <dt className="text-gray-ink">Method</dt>
                      <dd className="text-ink">{paymentMethodLabel(method)}</dd>
                    </div>
                    <div className="flex justify-between gap-3 py-2.5">
                      <dt className="text-gray-ink">Reference</dt>
                      <dd className="truncate text-ink">
                        {isCash ? 'Paid in person' : reference.trim() || '—'}
                      </dd>
                    </div>
                    {isCash ? null : (
                      <div className="flex justify-between gap-3 py-2.5">
                        <dt className="text-gray-ink">Screenshot</dt>
                        <dd className="text-ink">{receipt ? 'Attached' : 'None'}</dd>
                      </div>
                    )}
                  </dl>
                  <Button type="submit" size="lg" disabled={submit.isPending}>
                    {submit.isPending ? 'Submitting…' : `Submit ${formatPeso(detail.total_due)}`}
                  </Button>
                  <p className="text-xs text-gray-ink">
                    Submitting doesn&apos;t move money. It tells your landlord you&apos;ve paid so
                    they can verify it.
                  </p>
                </FormStep>
              </form>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
