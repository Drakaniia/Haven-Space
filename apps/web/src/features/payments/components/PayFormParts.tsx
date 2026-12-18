import { useEffect, useId, useState, type ReactNode } from 'react';
import type { UtilityCollectionMode } from '@haven-space/contracts/payments';
import { Button } from '../../../shared/ui/Button';
import { Icon } from '../../../shared/ui/Icon';
import { PAYMENT_METHODS } from '../payments';

/** A boarder claim has no place to name a custom method, so "Other" is the landlord's only (D12). */
const BOARDER_METHODS = PAYMENT_METHODS.filter(option => option.value !== 'other');

/** Face-to-face vs online: cash needs no reference or screenshot. */
export const METHOD_GROUPS = [
  {
    key: 'in_person',
    title: 'Face to face',
    hint: 'You handed the cash to your landlord in person.',
    methods: BOARDER_METHODS.filter(option => option.value === 'cash'),
  },
  {
    key: 'online',
    title: 'Online',
    hint: 'You sent it through GCash, a bank, or a card.',
    methods: BOARDER_METHODS.filter(option => option.value !== 'cash'),
  },
];

/** The method groups a charge accepts: a utility bill can be cash-only or online-only (#108). */
export function methodGroupsFor(mode: UtilityCollectionMode) {
  if (mode === 'cash') return METHOD_GROUPS.filter(group => group.key === 'in_person');
  if (mode === 'online') return METHOD_GROUPS.filter(group => group.key === 'online');
  return METHOD_GROUPS;
}

/** One numbered block of the pay form. */
export function FormStep({
  number,
  title,
  description,
  children,
}: {
  number: number;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="border-t border-border/80 pt-6 first:border-t-0 first:pt-0">
      <fieldset>
        <legend className="w-full">
          <span className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-mint text-xs font-bold text-primary-dark"
            >
              {number}
            </span>
            <span className="font-display text-lg font-medium tracking-[-0.01em] text-ink">
              <span className="sr-only">Step {number}: </span>
              {title}
            </span>
          </span>
        </legend>
        {description ? <p className="mt-1.5 pl-10 text-sm text-gray-ink">{description}</p> : null}
        <div className="mt-4 flex flex-col gap-4 sm:pl-10">{children}</div>
      </fieldset>
    </div>
  );
}

export function ReceiptPicker({
  file,
  onChange,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const inputId = useId();

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  if (file) {
    return (
      <div className="flex items-center gap-4 rounded-xl border border-border-strong bg-surface p-3">
        {preview ? (
          <img
            src={preview}
            alt="Selected receipt"
            className="h-16 w-16 shrink-0 rounded-lg object-cover"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">{file.name}</p>
          <p className="text-xs text-gray-ink">{Math.max(1, Math.round(file.size / 1024))} KB</p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
          Remove
        </Button>
      </div>
    );
  }

  return (
    <div>
      <label
        htmlFor={inputId}
        className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong bg-cream/60 px-4 py-6 text-center transition-colors hover:border-primary/60 hover:bg-mint/40 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15"
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-mint text-primary">
          <Icon name="photo" size={20} />
        </span>
        <span className="text-sm font-semibold text-ink">Add a photo of your receipt</span>
        <span className="text-xs text-gray-ink">
          A screenshot of the GCash or bank confirmation works. Optional, but it speeds things up.
        </span>
        <input
          id={inputId}
          type="file"
          accept="image/*"
          aria-label="Receipt (optional)"
          onChange={event => onChange(event.target.files?.[0] ?? null)}
          className="sr-only"
        />
      </label>
    </div>
  );
}
