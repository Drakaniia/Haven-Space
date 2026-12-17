import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { UtilityCollectionMode } from '@haven-space/contracts/payments';

import { Button } from '../../../../shared/ui/Button';
import { Field, SelectInput, TextArea, TextInput } from '../../../../shared/ui/Field';
import { getRooms } from '../../../landlord/properties.api';
import {
  UTILITY_CATEGORIES,
  applyBillChange,
  createBillDraft,
  listEligibleTenants,
  peso,
  previewBillChange,
  updateBillDraft,
  uploadBillImage,
  type BillDetail,
  type BillDraftInput,
  type ShareChange,
  type TenantInput,
  type UtilityCategory,
} from '../../utility-bills.api';

interface TenantRow {
  boarder_id: number;
  boarder_name: string;
  room_number: string;
  mid_period: boolean;
  included: boolean;
  exclusion_reason: string;
  amount: string;
  collected: boolean;
}

const CHANGE_LABEL: Record<ShareChange['action'], string> = {
  none: 'No change',
  new_share: 'New share',
  update_share: 'Share updated',
  extra_charge: 'Extra charge for the difference',
  remove_share: 'Share removed',
  refund: 'Refund owed',
};

/**
 * One form for both lives of a utility bill (issue #100). A draft edits everything
 * and lists tenants whose stay overlaps the period (mid-period movers start
 * included, flagged). A published bill keeps its period, rooms and tenant snapshot;
 * money changes go through a server preview the landlord confirms before applying.
 */
export function BillForm({
  token,
  propertyId,
  initial,
  onSaved,
  onCancel,
}: {
  token: string;
  propertyId: number;
  initial?: BillDetail;
  onSaved: (detail: BillDetail) => void;
  onCancel: () => void;
}) {
  const bill = initial?.bill;
  const published = bill?.status === 'published';
  const [category, setCategory] = useState<UtilityCategory>(bill?.category ?? 'electricity');
  const [title, setTitle] = useState(bill?.title ?? '');
  const [description, setDescription] = useState(bill?.description ?? '');
  const [total, setTotal] = useState(bill ? String(bill.total) : '');
  const [periodStart, setPeriodStart] = useState(bill?.period_start ?? '');
  const [periodEnd, setPeriodEnd] = useState(bill?.period_end ?? '');
  const [dueDate, setDueDate] = useState(bill?.due_date ?? '');
  const [roomIds, setRoomIds] = useState<number[]>(bill?.room_ids ?? []);
  const [allocation, setAllocation] = useState<'equal' | 'manual'>(
    bill?.allocation_method ?? 'equal'
  );
  const [collection, setCollection] = useState<UtilityCollectionMode>(
    bill?.collection_mode ?? 'both'
  );
  const [imageUrl, setImageUrl] = useState<string | null>(bill?.image_url ?? null);
  const [rows, setRows] = useState<TenantRow[]>(
    () =>
      initial?.tenants.map(t => ({
        boarder_id: t.boarder_id,
        boarder_name: t.boarder_name,
        room_number: t.room_number,
        mid_period: false,
        included: Boolean(t.included),
        exclusion_reason: t.exclusion_reason ?? '',
        amount: t.included ? String(t.amount) : '',
        collected: Boolean(t.collected),
      })) ?? []
  );
  const [preview, setPreview] = useState<ShareChange[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const roomsQuery = useQuery({
    queryKey: ['landlord-rooms', propertyId],
    queryFn: () => getRooms(token, propertyId),
    enabled: !published,
  });

  const periodReady = Boolean(periodStart && periodEnd && periodStart <= periodEnd);
  const eligibleQuery = useQuery({
    queryKey: ['utility-bill-tenants', propertyId, periodStart, periodEnd, roomIds],
    queryFn: () => listEligibleTenants(token, propertyId, { periodStart, periodEnd, roomIds }),
    enabled: !published && periodReady,
  });

  // Re-scope the tenant list when the period or rooms change, keeping choices already made.
  useEffect(() => {
    const eligible = eligibleQuery.data?.data.tenants;
    if (!eligible) return;
    setRows(previous => {
      const kept = new Map(previous.map(row => [row.boarder_id, row]));
      return eligible.map(t => {
        const old = kept.get(t.boarder_id);
        return {
          boarder_id: t.boarder_id,
          boarder_name: t.boarder_name,
          room_number: t.room_number,
          mid_period: t.mid_period,
          included: old?.included ?? true,
          exclusion_reason: old?.exclusion_reason ?? '',
          amount: old?.amount ?? '',
          collected: old?.collected ?? false,
        };
      });
    });
  }, [eligibleQuery.data]);

  const includedCount = rows.filter(row => row.included).length;
  const totalNumber = Number(total || 0);
  const manualSum = rows
    .filter(row => row.included)
    .reduce((sum, row) => sum + Math.round(Number(row.amount || 0) * 100), 0);
  const equalShare = includedCount > 0 ? Math.floor((totalNumber * 100) / includedCount) / 100 : 0;

  const tenantsPayload = (): TenantInput[] =>
    rows.map(row => ({
      boarder_id: row.boarder_id,
      included: row.included,
      exclusion_reason: row.included ? null : row.exclusion_reason.trim(),
      amount: allocation === 'manual' && row.included ? Number(row.amount || 0) : undefined,
      collected: collection !== 'online' && row.included ? row.collected : undefined,
    }));

  const draftPayload = (): BillDraftInput => ({
    category,
    title: title.trim(),
    description: description.trim(),
    total: totalNumber,
    period_start: periodStart,
    period_end: periodEnd,
    due_date: dueDate,
    room_ids: roomIds,
    allocation_method: allocation,
    collection_mode: collection,
    image_url: imageUrl,
    tenants: tenantsPayload(),
  });

  const changePayload = () => ({
    category,
    title: title.trim(),
    description: description.trim(),
    due_date: dueDate,
    total: totalNumber,
    allocation_method: allocation,
    image_url: imageUrl,
    tenants: tenantsPayload(),
  });

  const upload = useMutation({
    mutationFn: (file: File) => uploadBillImage(token, propertyId, file),
    onSuccess: url => setImageUrl(url),
    onError: err => setError(err.message),
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!bill) return (await createBillDraft(token, propertyId, draftPayload())).data;
      if (!published) return (await updateBillDraft(token, bill.id, draftPayload())).data;
      return (await applyBillChange(token, bill.id, changePayload())).data;
    },
    onSuccess: detail => onSaved(detail),
    onError: err => setError(err.message),
  });

  const runPreview = useMutation({
    mutationFn: () => previewBillChange(token, bill!.id, changePayload()),
    onSuccess: res => setPreview(res.data.changes),
    onError: err => setError(err.message),
  });

  const validation = useMemo(() => {
    if (!title.trim()) return 'Give the bill a title';
    if (!(totalNumber > 0)) return 'Enter the bill total';
    if (!periodReady) return 'Enter a valid billing period';
    if (!dueDate) return 'Enter a due date';
    if (includedCount === 0) return 'Include at least one tenant';
    if (rows.some(row => !row.included && !row.exclusion_reason.trim()))
      return 'Give a reason for every excluded tenant';
    if (allocation === 'manual' && manualSum !== Math.round(totalNumber * 100))
      return `Shares add up to ${peso(manualSum / 100)}, not ${peso(totalNumber)}`;
    return null;
  }, [title, totalNumber, periodReady, dueDate, includedCount, rows, allocation, manualSum]);

  const updateRow = (boarderId: number, patch: Partial<TenantRow>) => {
    setPreview(null);
    setRows(prev => prev.map(row => (row.boarder_id === boarderId ? { ...row, ...patch } : row)));
  };

  const rooms = roomsQuery.data?.data.rooms ?? [];
  const blocked = preview?.some(change => change.blocked) ?? false;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Category" htmlFor="bill-category">
          <SelectInput
            id="bill-category"
            value={category}
            onChange={e => setCategory(e.target.value as UtilityCategory)}
          >
            {UTILITY_CATEGORIES.map(item => (
              <option key={item} value={item}>
                {item.charAt(0).toUpperCase() + item.slice(1)}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field label="Title" htmlFor="bill-title">
          <TextInput
            id="bill-title"
            value={title}
            maxLength={120}
            onChange={e => setTitle(e.target.value)}
            placeholder="e.g., Electricity – November"
          />
        </Field>
        <Field label="Total amount (₱)" htmlFor="bill-total">
          <TextInput
            id="bill-total"
            type="number"
            min="0"
            step="0.01"
            value={total}
            onChange={e => {
              setTotal(e.target.value);
              setPreview(null);
            }}
          />
        </Field>
        <Field label="Due date" htmlFor="bill-due">
          <TextInput
            id="bill-due"
            type="date"
            value={dueDate}
            onChange={e => setDueDate(e.target.value)}
          />
        </Field>
        <Field label="Period start" htmlFor="bill-start">
          <TextInput
            id="bill-start"
            type="date"
            value={periodStart}
            disabled={published}
            onChange={e => setPeriodStart(e.target.value)}
          />
        </Field>
        <Field label="Period end" htmlFor="bill-end">
          <TextInput
            id="bill-end"
            type="date"
            value={periodEnd}
            disabled={published}
            onChange={e => setPeriodEnd(e.target.value)}
          />
        </Field>
      </div>

      <Field label="Description (optional)" htmlFor="bill-description">
        <TextArea
          id="bill-description"
          rows={2}
          value={description}
          onChange={e => setDescription(e.target.value)}
        />
      </Field>

      <Field label="Bill photo (optional)" htmlFor="bill-image">
        <input
          id="bill-image"
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp"
          className="text-sm"
          onChange={e => {
            const file = e.target.files?.[0];
            if (file) upload.mutate(file);
          }}
        />
        {upload.isPending ? <p className="mt-1 text-xs text-gray-ink">Uploading…</p> : null}
        {imageUrl ? (
          <img
            src={imageUrl}
            alt="Uploaded bill"
            className="mt-2 max-h-40 rounded-lg border border-border"
          />
        ) : null}
      </Field>

      {!published ? (
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-ink">
            Rooms (none selected = whole property)
          </legend>
          <div className="flex flex-wrap gap-2">
            {rooms.map(room => (
              <label
                key={room.id}
                className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-sm"
              >
                <input
                  type="checkbox"
                  checked={roomIds.includes(room.id)}
                  onChange={e =>
                    setRoomIds(prev =>
                      e.target.checked ? [...prev, room.id] : prev.filter(id => id !== room.id)
                    )
                  }
                />
                Room {room.room_number}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Split" htmlFor="bill-allocation">
          <SelectInput
            id="bill-allocation"
            value={allocation}
            onChange={e => {
              setAllocation(e.target.value as 'equal' | 'manual');
              setPreview(null);
            }}
          >
            <option value="equal">Equal per included tenant</option>
            <option value="manual">Set each tenant's amount</option>
          </SelectInput>
        </Field>
        <Field label="Collection" htmlFor="bill-collection">
          <SelectInput
            id="bill-collection"
            value={collection}
            disabled={published}
            onChange={e => setCollection(e.target.value as UtilityCollectionMode)}
          >
            <option value="both">Online or cash</option>
            <option value="online">Online only (GCash, bank, card)</option>
            <option value="cash">Cash only (I collect it myself)</option>
          </SelectInput>
        </Field>
      </div>

      <section>
        <p className="mb-2 text-sm font-medium text-ink">
          Tenants · {includedCount} included
          {allocation === 'equal' && includedCount > 0 ? ` · about ${peso(equalShare)} each` : ''}
          {allocation === 'manual'
            ? ` · ${peso(manualSum / 100)} of ${peso(totalNumber)} assigned`
            : ''}
        </p>
        {!published && !periodReady ? (
          <p className="text-sm text-gray-ink">Enter the billing period to list tenants.</p>
        ) : null}
        {periodReady && rows.length === 0 && !eligibleQuery.isLoading ? (
          <p className="text-sm text-gray-ink">
            No tenants stayed in the selected rooms during this period.
          </p>
        ) : null}
        <div className="divide-y divide-border/80">
          {rows.map(row => (
            <div key={row.boarder_id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
              <label className="flex min-w-48 items-center gap-2">
                <input
                  type="checkbox"
                  checked={row.included}
                  onChange={e => updateRow(row.boarder_id, { included: e.target.checked })}
                />
                <span className="font-medium text-ink">{row.boarder_name}</span>
                <span className="text-xs text-gray-ink">Room {row.room_number}</span>
              </label>
              {row.mid_period ? (
                <span className="rounded-md bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-ink">
                  Moved in/out during period
                </span>
              ) : null}
              {row.included && allocation === 'manual' ? (
                <TextInput
                  aria-label={`Amount for ${row.boarder_name}`}
                  type="number"
                  min="0"
                  step="0.01"
                  className="w-32"
                  value={row.amount}
                  onChange={e => updateRow(row.boarder_id, { amount: e.target.value })}
                />
              ) : null}
              {row.included && collection !== 'online' && !published ? (
                <label className="flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={row.collected}
                    onChange={e => updateRow(row.boarder_id, { collected: e.target.checked })}
                  />
                  Already collected
                </label>
              ) : null}
              {!row.included ? (
                <TextInput
                  aria-label={`Reason for excluding ${row.boarder_name}`}
                  className="flex-1"
                  placeholder="Reason for excluding (required)"
                  value={row.exclusion_reason}
                  onChange={e => updateRow(row.boarder_id, { exclusion_reason: e.target.value })}
                />
              ) : null}
            </div>
          ))}
        </div>
      </section>

      {preview ? (
        <section className="rounded-xl border border-border p-3 text-sm">
          <p className="mb-2 font-medium text-ink">Review changes before applying</p>
          <ul className="space-y-1">
            {preview
              .filter(change => change.action !== 'none')
              .map(change => {
                const name =
                  rows.find(row => row.boarder_id === change.boarder_id)?.boarder_name ??
                  `Tenant ${change.boarder_id}`;
                return (
                  <li
                    key={change.boarder_id}
                    className={change.blocked ? 'text-error-ink' : 'text-gray-ink'}
                  >
                    <span className="font-medium text-ink">{name}</span>: {peso(change.before)} →{' '}
                    {peso(change.after)} · {CHANGE_LABEL[change.action]}
                    {change.refund_due > 0 ? ` (${peso(change.refund_due)} to refund)` : ''}
                    {change.blocked ? ' · blocked: a payment is waiting for verification' : ''}
                  </li>
                );
              })}
            {preview.every(change => change.action === 'none') ? (
              <li className="text-gray-ink">No money changes; only details will update.</li>
            ) : null}
          </ul>
          <p className="mt-2 text-xs text-gray-ink">
            Affected tenants are notified when you apply.
          </p>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-error-ink">
          {error}
        </p>
      ) : null}
      {validation ? <p className="text-sm text-gray-ink">{validation}</p> : null}

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {published && !preview ? (
          <Button
            disabled={Boolean(validation) || runPreview.isPending}
            onClick={() => {
              setError(null);
              runPreview.mutate();
            }}
          >
            {runPreview.isPending ? 'Checking…' : 'Preview changes'}
          </Button>
        ) : (
          <Button
            disabled={Boolean(validation) || save.isPending || blocked}
            onClick={() => {
              setError(null);
              save.mutate();
            }}
          >
            {save.isPending ? 'Saving…' : published ? 'Apply changes' : 'Save draft'}
          </Button>
        )}
      </div>
    </div>
  );
}
