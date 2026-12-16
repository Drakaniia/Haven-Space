import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';

import { Button } from '../../../shared/ui/Button';
import { Field, TextInput } from '../../../shared/ui/Field';
import { Modal } from '../../../shared/ui/Modal';
import { logLandlordAmenityUsage } from '../amenities.api';
import { formatPeso, manilaToday } from '../payments';
import type { AmenityBoarderOption, PaidAmenity } from '@haven-space/contracts/payments';
import { defaultDueDatePlus3 } from './amenity-presets';

export function LogUsageModal({
  amenity,
  propertyId,
  boarders,
  token,
  onClose,
  onDone,
  onError,
}: {
  amenity: PaidAmenity | null;
  propertyId: number | null;
  boarders: AmenityBoarderOption[];
  token: string;
  onClose: () => void;
  onDone: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [selectedApps, setSelectedApps] = useState<number[]>([]);
  const [quantity, setQuantity] = useState('1');
  const [prevReading, setPrevReading] = useState('');
  const [currReading, setCurrReading] = useState('');
  const [dueDate, setDueDate] = useState(() => defaultDueDatePlus3(manilaToday()));
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!amenity) return;
    setSelectedApps(boarders[0] ? [boarders[0].application_id] : []);
    setQuantity('1');
    setPrevReading('');
    setCurrReading('');
    setDueDate(defaultDueDatePlus3(manilaToday()));
    setNotes('');
  }, [amenity, boarders]);

  const useReadings = Boolean(amenity?.is_metered && prevReading !== '' && currReading !== '');
  const computedQty = useReadings
    ? Math.max(Number(currReading) - Number(prevReading), 0)
    : Math.max(Number(quantity || 0), 0);
  const totalPerBoarder = amenity ? computedQty * amenity.price : 0;

  const log = useMutation({
    mutationFn: () =>
      logLandlordAmenityUsage(token, propertyId!, amenity!.id, {
        application_ids: selectedApps,
        quantity: useReadings ? undefined : Number(quantity),
        previous_reading: useReadings ? Number(prevReading) : null,
        current_reading: useReadings ? Number(currReading) : null,
        due_date: dueDate || null,
        notes: notes.trim() || null,
      }),
    onSuccess: () => {
      onDone('Usage logged and billed');
      onClose();
    },
    onError: err => onError(err.message),
  });

  const toggleBoarder = (id: number) =>
    setSelectedApps(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  const canSubmit =
    selectedApps.length > 0 &&
    computedQty > 0 &&
    (!useReadings || Number(currReading) > Number(prevReading));

  return (
    <Modal open={Boolean(amenity)} title={`Log ${amenity?.name ?? 'usage'}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div>
          <p className="mb-1.5 text-sm font-semibold text-ink">Select boarder(s)</p>
          <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-border-strong p-3">
            {boarders.map(b => (
              <label key={b.application_id} className="flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={selectedApps.includes(b.application_id)}
                  onChange={() => toggleBoarder(b.application_id)}
                />
                {b.boarder_name} <span className="text-gray-ink">({b.room_title})</span>
              </label>
            ))}
            {boarders.length === 0 ? (
              <p className="text-sm text-gray-ink">No active confirmed boarders.</p>
            ) : null}
          </div>
        </div>

        {amenity?.is_metered ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={`Previous reading (${amenity.unit_label})`} htmlFor="prev-reading">
              <TextInput
                id="prev-reading"
                type="number"
                min="0"
                step="0.01"
                value={prevReading}
                onChange={e => setPrevReading(e.target.value)}
              />
            </Field>
            <Field label={`Current reading (${amenity.unit_label})`} htmlFor="curr-reading">
              <TextInput
                id="curr-reading"
                type="number"
                min="0"
                step="0.01"
                value={currReading}
                onChange={e => setCurrReading(e.target.value)}
              />
            </Field>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {!useReadings ? (
            <Field label={`Quantity (${amenity?.unit_label ?? 'unit'})`} htmlFor="usage-qty">
              <TextInput
                id="usage-qty"
                type="number"
                min="0.01"
                step="0.01"
                value={quantity}
                onChange={e => setQuantity(e.target.value)}
              />
            </Field>
          ) : (
            <div className="flex items-end pb-2 text-sm text-ink">
              Computed usage:{' '}
              <span className="ml-1 font-semibold">
                {computedQty} {amenity?.unit_label}
              </span>
            </div>
          )}

          <Field label="Due date" htmlFor="usage-due">
            <TextInput
              id="usage-due"
              type="date"
              value={dueDate}
              onChange={e => setDueDate(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Note (optional)" htmlFor="usage-note">
          <TextInput
            id="usage-note"
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Optional reading or load note"
          />
        </Field>

        <p className="text-sm text-gray-ink">
          Charge per selected boarder:{' '}
          <span className="font-semibold text-ink">{formatPeso(totalPerBoarder)}</span>
        </p>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!canSubmit || log.isPending} onClick={() => log.mutate()}>
            {log.isPending ? 'Posting...' : 'Post charge'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
