import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';

import { Button } from '../../../../shared/ui/Button';
import { Field, TextInput } from '../../../../shared/ui/Field';
import { StatusBadge } from '../../../../shared/ui/StatusBadge';
import { recordLandlordPayment } from '../../payments.api';
import {
  SHARE_STATUS_LABEL,
  cancelBill,
  deleteBillDraft,
  markShareRefunded,
  peso,
  publishBill,
  type BillDetail,
} from '../../utility-bills.api';
import { formatPaymentDate } from '../../payments';

/**
 * Landlord view of one utility bill (issue #100): monitoring counts, per-tenant
 * shares (excluded tenants with their reason), and the lifecycle actions —
 * publish, edit/correct, cancel with a reason, delete a draft, record a cash
 * payment on an open share, and mark a correction refund as handed back.
 */
export function BillDetailPanel({
  token,
  detail,
  onChanged,
  onDeleted,
  onEdit,
  onError,
}: {
  token: string;
  detail: BillDetail;
  onChanged: (detail: BillDetail | null, message: string) => void;
  onDeleted: () => void;
  onEdit: () => void;
  onError: (message: string) => void;
}) {
  const { bill, tenants, summary, events } = detail;
  const [cancelReason, setCancelReason] = useState('');
  const [collectedOn, setCollectedOn] = useState('');
  const [confirmPublish, setConfirmPublish] = useState(false);

  const act = useMutation({
    mutationFn: async (action: () => Promise<{ data: BillDetail } | null>) => await action(),
    onError: err => onError(err.message),
  });
  const run = (action: () => Promise<{ data: BillDetail } | null>, message: string) =>
    act.mutate(action, { onSuccess: res => onChanged(res?.data ?? null, message) });

  const stats: Array<[string, string]> = [
    ['Total', peso(summary.total)],
    ['Collected', peso(summary.collected)],
    ['Outstanding', peso(summary.outstanding)],
    ['Paid', String(summary.paid_count)],
    ['Unpaid', String(summary.unpaid_count)],
    ['Pending verification', String(summary.pending_verification_count)],
    ['Overdue', String(summary.overdue_count)],
    ['Excluded', String(summary.excluded_count)],
  ];

  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={bill.status} />
        <span className="capitalize text-gray-ink">{bill.category}</span>
        <span className="text-gray-ink">
          · {formatPaymentDate(bill.period_start)} – {formatPaymentDate(bill.period_end)} · due{' '}
          {formatPaymentDate(bill.due_date)}
        </span>
      </div>
      {bill.description ? <p className="text-gray-ink">{bill.description}</p> : null}
      {bill.cancel_reason ? (
        <p className="text-error-ink">Cancelled: {bill.cancel_reason}</p>
      ) : null}

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-subtle px-3 py-2">
            <dt className="text-xs text-gray-ink">{label}</dt>
            <dd className="font-semibold text-ink">{value}</dd>
          </div>
        ))}
      </dl>

      {bill.image_url ? (
        <a href={bill.image_url} target="_blank" rel="noreferrer">
          <img
            src={bill.image_url}
            alt={`Original ${bill.title} bill`}
            className="max-h-48 rounded-xl border border-border"
          />
        </a>
      ) : null}

      <section>
        <p className="mb-1 font-medium text-ink">Tenants</p>
        <div className="divide-y divide-border/80">
          {tenants.map(tenant => (
            <div
              key={tenant.boarder_id}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <div>
                <p className="font-medium text-ink">
                  {tenant.boarder_name}{' '}
                  <span className="text-xs text-gray-ink">Room {tenant.room_number}</span>
                </p>
                {!tenant.included ? (
                  <p className="text-xs text-gray-ink">Excluded: {tenant.exclusion_reason}</p>
                ) : null}
                {tenant.refund_due_cents > 0 ? (
                  <p className="text-xs text-warning-ink">
                    Refund owed: {peso(tenant.refund_due_cents / 100)}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                {tenant.included ? (
                  <span className="font-semibold text-ink">{peso(tenant.amount)}</span>
                ) : null}
                {tenant.included ? (
                  <StatusBadge status={tenant.status} label={SHARE_STATUS_LABEL[tenant.status]} />
                ) : (
                  <StatusBadge status="excluded" />
                )}
                {bill.status === 'published' && tenant.open_charge_id ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={act.isPending}
                    onClick={() => {
                      const chargeId = tenant.open_charge_id!;
                      act.mutate(
                        async () => {
                          await recordLandlordPayment(token, chargeId, { payment_method: 'cash' });
                          return null;
                        },
                        {
                          onSuccess: () =>
                            onChanged(null, `Cash payment recorded for ${tenant.boarder_name}`),
                        }
                      );
                    }}
                  >
                    Record cash
                  </Button>
                ) : null}
                {tenant.refund_due_cents > 0 ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={act.isPending}
                    onClick={() =>
                      run(
                        () => markShareRefunded(token, bill.id, tenant.boarder_id),
                        'Refund marked as handed back'
                      )
                    }
                  >
                    Mark refunded
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </section>

      {bill.status === 'draft' ? (
        <section className="space-y-2">
          {bill.collection_mode === 'manual' ? (
            <Field
              label="Collection date (for tenants marked collected)"
              htmlFor="bill-collected-on"
            >
              <TextInput
                id="bill-collected-on"
                type="date"
                value={collectedOn}
                onChange={e => setCollectedOn(e.target.value)}
              />
            </Field>
          ) : null}
          {confirmPublish ? (
            <p className="text-gray-ink">
              Publishing bills {summary.included_count} tenant
              {summary.included_count === 1 ? '' : 's'} and notifies them. Continue?
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              disabled={act.isPending}
              onClick={() =>
                act.mutate(
                  async () => {
                    await deleteBillDraft(token, bill.id);
                    return null;
                  },
                  { onSuccess: onDeleted }
                )
              }
            >
              Delete draft
            </Button>
            <Button variant="outline" onClick={onEdit}>
              Edit draft
            </Button>
            {confirmPublish ? (
              <Button
                disabled={act.isPending}
                onClick={() =>
                  run(() => publishBill(token, bill.id, collectedOn || undefined), 'Bill published')
                }
              >
                Confirm publish
              </Button>
            ) : (
              <Button onClick={() => setConfirmPublish(true)}>Publish</Button>
            )}
          </div>
        </section>
      ) : null}

      {bill.status === 'published' ? (
        <section className="space-y-2">
          <div className="flex justify-end">
            <Button variant="outline" onClick={onEdit}>
              Edit / correct bill
            </Button>
          </div>
          <Field label="Cancel reason" htmlFor="bill-cancel-reason">
            <TextInput
              id="bill-cancel-reason"
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              placeholder="Required to cancel"
            />
          </Field>
          <div className="flex justify-end">
            <Button
              variant="ghost"
              disabled={!cancelReason.trim() || act.isPending}
              onClick={() =>
                run(() => cancelBill(token, bill.id, cancelReason.trim()), 'Bill cancelled')
              }
            >
              Cancel bill
            </Button>
          </div>
          <p className="text-xs text-gray-ink">
            Cancelling stops new payments. Payments already made stay on record.
          </p>
        </section>
      ) : null}

      {events.length > 0 ? (
        <section>
          <p className="mb-1 font-medium text-ink">History</p>
          <ul className="space-y-1 text-xs text-gray-ink">
            {events.map(event => (
              <li key={event.id}>
                {formatPaymentDate(event.created_at)} · {event.actor_name} ·{' '}
                {event.action.replaceAll('_', ' ')}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
