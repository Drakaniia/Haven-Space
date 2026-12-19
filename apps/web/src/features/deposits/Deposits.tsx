import { useState, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DEPOSIT_CATEGORIES,
  DEPOSIT_ENTRY_TYPES,
  type DepositAccountDetail,
} from '@haven-space/contracts/deposits';
import { useAuth } from '../auth/auth-context';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { PageHeader } from '../../shared/ui/PageHeader';
import { accountsFor, detailsFor, postAction } from './deposits.api';
import { inputClass } from './Policy';

const money = (cents: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(cents / 100);
const label = (s: string) => s.replaceAll('_', ' ');
type Action = { path: string; body: Record<string, unknown> };

function EntryForm({
  account,
  submit,
  busy,
}: {
  account: DepositAccountDetail;
  submit: (a: Action) => void;
  busy: boolean;
}) {
  const [type, setType] = useState('payment');
  const [category, setCategory] = useState('security_deposit');
  const key = useRef('');
  const credit = type === 'payment' || type === 'adjustment_in';
  return (
    <details className="rounded-xl bg-subtle p-4">
      <summary className="cursor-pointer font-semibold">Record transaction</summary>
      <form
        className="mt-3 grid gap-3 sm:grid-cols-2"
        onChange={() => {
          key.current = '';
        }}
        onSubmit={event => {
          event.preventDefault();
          const data = Object.fromEntries(new FormData(event.currentTarget));
          key.current ||= crypto.randomUUID();
          submit({
            path: account.id + '/entries',
            body: {
              ...data,
              amount_cents: Math.round(Number(data.amount) * 100),
              idempotency_key: key.current,
            },
          });
        }}
      >
        <label>
          Category
          <select
            name="category"
            className={inputClass}
            value={category}
            onChange={e => setCategory(e.target.value)}
          >
            {DEPOSIT_CATEGORIES.map(c => (
              <option key={c} value={c}>
                {label(c)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Transaction
          <select
            name="entry_type"
            className={inputClass}
            value={type}
            onChange={e => setType(e.target.value)}
          >
            {DEPOSIT_ENTRY_TYPES.map(t => (
              <option key={t} value={t}>
                {label(t)}
              </option>
            ))}
          </select>
        </label>
        {credit && (
          <p className="sm:col-span-2">
            Record only money received outside Payments. Verified bills appear automatically.
          </p>
        )}
        {!credit && (
          <label>
            Original payment
            <select name="source_entry_id" className={inputClass} required>
              <option value="">Choose a payment</option>
              {account.entries
                .filter(
                  e =>
                    e.category === category && ['payment', 'adjustment_in'].includes(e.entry_type)
                )
                .map(e => (
                  <option key={e.id} value={e.id}>
                    #{e.id} · {e.entry_date} · {money(e.amount_cents)} {e.period_start}
                  </option>
                ))}
            </select>
          </label>
        )}
        {type === 'application' && (
          <label>
            Bill to pay in full
            <select name="related_payment_id" className={inputClass} required>
              <option value="">Choose a bill</option>
              {account.bills.map(b => (
                <option key={b.id} value={b.id}>
                  #{b.id} · {b.charge_type} · {money(b.amount_cents)} · {b.period_start} ·{' '}
                  {b.period_end}
                </option>
              ))}
            </select>
          </label>
        )}
        {category === 'advance_rent' && (credit || type === 'application') && (
          <>
            <label>
              Period start
              <input className={inputClass} type="date" name="period_start" required />
            </label>
            <label>
              Period end
              <input className={inputClass} type="date" name="period_end" required />
            </label>
          </>
        )}
        <label>
          Amount (PHP)
          <input className={inputClass} type="number" min=".01" step=".01" name="amount" required />
        </label>
        <label>
          Transaction date
          <input className={inputClass} type="date" name="entry_date" required />
        </label>
        <label>
          Reason
          <input className={inputClass} name="description" required />
        </label>
        <label>
          Evidence link
          <input className={inputClass} type="url" name="evidence_url" placeholder="https://" />
        </label>
        {type === 'refund' && (
          <label>
            Refund method
            <input className={inputClass} name="refund_method" required />
          </label>
        )}
        <Button type="submit" disabled={busy}>
          Record {label(type)}
        </Button>
      </form>
    </details>
  );
}

export function Deposits({ role }: { role: 'boarder' | 'landlord' }) {
  const { token, user } = useAuth();
  const [selected, setSelected] = useState<number>();
  const cache = useQueryClient();
  const landlord = role === 'landlord';
  const prefix = ['deposits', role, user?.id];
  const list = useQuery({
    queryKey: prefix,
    enabled: !!token,
    queryFn: () => accountsFor(token!, role),
  });
  const id = list.data?.accounts.find(a => a.id === selected)?.id ?? list.data?.accounts[0]?.id;
  const query = useQuery({
    queryKey: [...prefix, id],
    enabled: !!token && !!id,
    queryFn: () => detailsFor(token!, role, id!),
  });
  const action = useMutation({
    mutationFn: ({ path, body }: Action) => postAction(token!, role, path, body),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: prefix });
      await cache.invalidateQueries({ queryKey: ['clearance'] });
    },
  });
  const account = query.data;
  const settlement = account?.settlement;
  const error = list.error ?? query.error ?? action.error;
  return (
    <div className="space-y-5 text-sm">
      <PageHeader
        title={landlord ? 'Deposits & Advance Payments' : 'My Deposits & Advance Payments'}
        subtitle="Review payments, deductions and checkout settlements."
      />
      {list.data?.unlinked.map(b => (
        <Card key={b.id}>
          <h2 className="font-semibold">
            Earlier {b.charge_type} payment #{b.id} · {money(b.amount_cents)}
          </h2>
          <p>
            {b.boarder_name} · {b.property_name} · {b.paid_date}
          </p>
          <p>
            Excluded from the available balance until reconciled.{' '}
            {b.deposit_resolution && 'Earlier resolution requires manual review.'}
          </p>
          {landlord && !b.deposit_resolution && b.paid_date && (
            <form
              className="mt-2 space-y-2"
              onSubmit={e => {
                e.preventDefault();
                action.mutate({
                  path: 'reconcile/' + b.id,
                  body: Object.fromEntries(new FormData(e.currentTarget)),
                });
              }}
            >
              {b.charge_type === 'advance' && (
                <>
                  <label>
                    Agreed period start
                    <input
                      className={inputClass}
                      type="date"
                      name="period_start"
                      required
                      defaultValue={b.period_start ?? ''}
                      readOnly={!!b.period_start}
                    />
                  </label>
                  <label>
                    Agreed period end
                    <input
                      className={inputClass}
                      type="date"
                      name="period_end"
                      required
                      defaultValue={b.period_end ?? ''}
                      readOnly={!!b.period_end}
                    />
                  </label>
                </>
              )}
              <label className="block">
                <input type="checkbox" required /> This amount is still held in full and has no
                other ledger entry.
              </label>
              <Button type="submit" disabled={action.isPending}>
                Link verified payment
              </Button>
            </form>
          )}
        </Card>
      ))}
      {list.data?.accounts.length === 0 && <Card>No deposit accounts yet.</Card>}
      {(list.isLoading || query.isLoading) && <p role="status">Loading accounts...</p>}
      {!!list.data?.accounts.length && (
        <label className="block">
          Tenancy
          <select
            className={inputClass}
            value={id}
            disabled={action.isPending}
            onChange={e => {
              action.reset();
              setSelected(Number(e.target.value));
            }}
          >
            {list.data.accounts.map(a => (
              <option value={a.id} key={a.id}>
                {a.boarder_name} · {a.property_name} · Room {a.room_name} · #{a.application_id} ·{' '}
                {label(a.clearance_status)}
              </option>
            ))}
          </select>
        </label>
      )}
      {account && (
        <div className="space-y-4" key={account.id}>
          <div className="grid gap-3 lg:grid-cols-3">
            {account.balances.map(b => (
              <Card key={b.category}>
                <h2 className="font-semibold capitalize">{label(b.category)}</h2>
                <p className="my-2 font-display text-2xl">{money(b.remaining_cents)}</p>
                <p className="mb-3 text-primary">Available · {label(b.status)}</p>
                {Object.entries({
                  Original: b.original_cents,
                  'Adjustments in': b.adjustment_in_cents,
                  'Adjustments out': b.adjustment_out_cents,
                  Applied: b.applied_cents,
                  Deducted: b.deducted_cents,
                  Refunded: b.refunded_cents,
                  'Pending refund': b.pending_refund_cents,
                }).map(([k, v]) => (
                  <p className="flex justify-between gap-2" key={k}>
                    {k}
                    <span>{money(v)}</span>
                  </p>
                ))}
              </Card>
            ))}
          </div>
          <details>
            <summary className="cursor-pointer font-semibold">Agreed terms</summary>
            {Object.entries(account.policy_snapshot).map(([k, v]) => (
              <p key={k} className="break-words">
                {label(k)} · {k.endsWith('_cents') ? money(Number(v)) : String(v ?? '')}
              </p>
            ))}
          </details>
          {landlord &&
            ['not_required', 'pending_settlement'].includes(account.clearance_status) && (
              <EntryForm
                key={account.entries.length}
                account={account}
                submit={action.mutate}
                busy={action.isPending}
              />
            )}
          {settlement && (
            <Card className="space-y-2">
              <h2 className="font-semibold">Checkout · {label(account.clearance_status)}</h2>
              <p>
                Rent {money(settlement.outstanding_rent_cents)} · Utilities{' '}
                {money(settlement.unpaid_utilities_cents)} · Other charges{' '}
                {money(settlement.unpaid_other_cents)}
              </p>
              <p>
                Deductions {money(settlement.total_deductions_cents)} · Payable{' '}
                {money(settlement.total_payable_cents)} ·{' '}
                {['pending_settlement', 'disputed'].includes(settlement.status)
                  ? 'Held for review'
                  : 'Refunded'}{' '}
                {money(settlement.total_refundable_cents)}
              </p>
              <p>
                {settlement.settlement_date} {settlement.notes}
              </p>
              {settlement.evidence_url?.startsWith('https://') && (
                <a className="underline" href={settlement.evidence_url}>
                  Settlement evidence
                </a>
              )}
              {landlord && account.clearance_status === 'pending_settlement' && (
                <form
                  className="space-y-2"
                  onSubmit={e => {
                    e.preventDefault();
                    action.mutate({
                      path: id + '/settlement',
                      body: Object.fromEntries(new FormData(e.currentTarget)),
                    });
                  }}
                >
                  <label>
                    Final notes
                    <textarea className={inputClass} name="notes" required />
                  </label>
                  <label>
                    Evidence link
                    <input type="url" className={inputClass} name="evidence_url" />
                  </label>
                  <Button type="submit" disabled={action.isPending}>
                    Submit for boarder review
                  </Button>
                </form>
              )}
              {!landlord && account.clearance_status === 'for_review' && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={action.isPending}
                    onClick={() => {
                      if (confirm('Accept this final settlement?'))
                        action.mutate({ path: id + '/review', body: { confirm: true } });
                    }}
                  >
                    Accept settlement
                  </Button>
                  <Button
                    variant="outline"
                    disabled={action.isPending}
                    onClick={() => {
                      const reason = prompt('Describe the dispute');
                      if (reason) action.mutate({ path: id + '/review', body: { reason } });
                    }}
                  >
                    Dispute settlement
                  </Button>
                </div>
              )}
            </Card>
          )}
          {error && (
            <p role="alert" className="rounded-xl bg-error-tint p-3 text-error-ink">
              {error.message}
            </p>
          )}
          <Card>
            <h2 className="font-semibold">Transaction history</h2>
            {!account.entries.length && <p>No payments recorded.</p>}
            <ul className="divide-y divide-border">
              {account.entries.map(e => (
                <li key={e.id} className="space-y-1 break-words py-3">
                  <p className="font-semibold">
                    #{e.id} · {label(e.category)} · {label(e.entry_type)} · {money(e.amount_cents)}{' '}
                    · {label(e.status)}
                  </p>
                  <p>
                    {e.entry_date} · {e.description} · {e.performed_by_name} {e.refund_method}
                  </p>
                  {e.period_start && (
                    <p>
                      {e.period_start} to {e.period_end}
                    </p>
                  )}
                  {e.related_payment_id && <p>Bill #{e.related_payment_id}</p>}
                  {e.source_entry_id && <p>Original payment #{e.source_entry_id}</p>}
                  {e.evidence_url?.startsWith('https://') && (
                    <a className="underline" href={e.evidence_url}>
                      Evidence
                    </a>
                  )}
                  {e.dispute_reason && <p>{e.dispute_reason}</p>}
                  {!landlord && e.entry_type === 'refund' && e.status === 'pending' && (
                    <Button
                      disabled={action.isPending}
                      onClick={() => {
                        if (confirm('Have you received ' + money(e.amount_cents) + '?'))
                          action.mutate({ path: 'entries/' + e.id + '/confirm', body: {} });
                      }}
                    >
                      Confirm receipt
                    </Button>
                  )}
                  {!landlord &&
                    ((e.entry_type === 'deduction' &&
                      e.status === 'recorded' &&
                      Date.parse(e.dispute_deadline_at ?? '') > Date.now() &&
                      account.clearance_status !== 'settled') ||
                      (e.entry_type === 'refund' && e.status === 'pending')) && (
                      <Button
                        variant="outline"
                        disabled={action.isPending}
                        onClick={() => {
                          const reason = prompt('Why do you dispute this transaction?');
                          if (reason)
                            action.mutate({
                              path: 'entries/' + e.id + '/dispute',
                              body: { reason },
                            });
                        }}
                      >
                        Dispute
                      </Button>
                    )}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
      {error && !account && (
        <p role="alert" className="sticky bottom-4 rounded-xl bg-error-tint p-3 text-error-ink">
          {error.message}
        </p>
      )}
      {action.isSuccess && <p role="status">Saved.</p>}
    </div>
  );
}
