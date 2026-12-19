import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { DEPOSIT_ARRANGEMENTS, type DepositPolicy } from '@haven-space/contracts/deposits';
import { Card } from '../../shared/ui/Card';
import { Button } from '../../shared/ui/Button';
import { policyFor, savePolicy } from './deposits.api';
export const emptyPolicy: DepositPolicy = {
  property_id: 0,
  version: 0,
  arrangement: 'none',
  security_deposit_cents: 0,
  advance_rent_cents: 0,
  description: '',
  rental_period_months: 1,
  deposit_refundable: true,
  refund_conditions: '',
  permitted_deductions: [],
  allow_deposit_application: false,
  additional_terms: '',
};
export const inputClass =
  'block mt-1 w-full min-w-0 rounded-xl border border-border bg-surface px-3 py-2 text-ink';
export function PolicyFields({
  policy: p,
  onChange,
}: {
  policy: DepositPolicy;
  onChange: (p: DepositPolicy) => void;
}) {
  const update = (patch: Partial<DepositPolicy>) => onChange({ ...p, ...patch });
  return (
    <fieldset className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">
      <legend className="mb-2 font-semibold text-base">Deposits and advance payments</legend>
      <p className="sm:col-span-2">
        These terms replace room defaults for new tenancies. Scheduled advance rent covers the first
        rental period. Existing agreements stay unchanged.
      </p>
      <label>
        Arrangement
        <select
          className={inputClass}
          value={p.arrangement}
          onChange={e => update({ arrangement: e.target.value as DepositPolicy['arrangement'] })}
        >
          {DEPOSIT_ARRANGEMENTS.map(v => (
            <option key={v} value={v}>
              {v.replaceAll('_', ' ')}
            </option>
          ))}
        </select>
      </label>
      {p.arrangement !== 'none' && (
        <>
          {(['security_deposit_cents', 'advance_rent_cents'] as const).map(
            k =>
              (p.arrangement === 'both' ||
                p.arrangement === 'other' ||
                k.startsWith(p.arrangement)) && (
                <label key={k}>
                  {k === 'security_deposit_cents' ? 'Security deposit' : 'Advance rent'} (PHP)
                  <input
                    type="number"
                    min="0"
                    step=".01"
                    className={inputClass}
                    value={p[k] / 100}
                    onChange={e => update({ [k]: Math.round(Number(e.target.value) * 100) })}
                  />
                </label>
              )
          )}
          <label>
            Rental period (months)
            <input
              type="number"
              min="1"
              className={inputClass}
              value={p.rental_period_months ?? 1}
              onChange={e => update({ rental_period_months: Number(e.target.value) })}
            />
          </label>
          {(['description', 'refund_conditions', 'additional_terms'] as const).map(k => (
            <label key={k} className="capitalize">
              {k.replaceAll('_', ' ')}
              <textarea
                className={inputClass}
                value={p[k]}
                onChange={e => update({ [k]: e.target.value })}
              />
            </label>
          ))}
          <label>
            Permitted deductions, separated by commas
            <input
              className={inputClass}
              value={p.permitted_deductions.join(',')}
              onChange={e => update({ permitted_deductions: e.target.value.split(',') })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={p.deposit_refundable}
              onChange={e => update({ deposit_refundable: e.target.checked })}
            />{' '}
            Refundable security deposit
          </label>
          <label>
            <input
              type="checkbox"
              checked={p.allow_deposit_application}
              onChange={e => update({ allow_deposit_application: e.target.checked })}
            />{' '}
            Allow documented applications under the agreement
          </label>
        </>
      )}
    </fieldset>
  );
}
export function PolicyEditor({ token, id }: { token: string; id: number }) {
  const [draft, setDraft] = useState<DepositPolicy>();
  const query = useQuery({ queryKey: ['deposit-policy', id], queryFn: () => policyFor(token, id) });
  const save = useMutation({
    mutationFn: (value: DepositPolicy) => savePolicy(token, value),
    onSuccess: async () => {
      await query.refetch();
      setDraft(undefined);
    },
  });
  return (
    <Card>
      <details>
        <summary className="cursor-pointer font-semibold">Deposit and advance policy</summary>
        {query.data && (
          <form
            className="space-y-4 pt-4"
            onSubmit={e => {
              e.preventDefault();
              if (draft) save.mutate(draft);
            }}
          >
            <PolicyFields policy={draft ?? query.data} onChange={setDraft} />
            <Button type="submit" disabled={!draft || save.isPending}>
              Save policy
            </Button>
            {save.isSuccess && !draft && <p role="status">Policy saved.</p>}
          </form>
        )}
        {(query.error || save.error) && <p role="alert">{(query.error ?? save.error)?.message}</p>}
      </details>
    </Card>
  );
}
