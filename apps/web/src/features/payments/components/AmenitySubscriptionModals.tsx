import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';

import { Button } from '../../../shared/ui/Button';
import { Field, SelectInput, TextInput } from '../../../shared/ui/Field';
import { Modal } from '../../../shared/ui/Modal';
import { assignLandlordAmenity, updateAmenitySubscription } from '../amenities.api';
import { formatPeso, manilaToday } from '../payments';
import type {
  AmenityBoarderOption,
  PaidAmenity,
  TenancyAmenity,
} from '@haven-space/contracts/payments';
import { defaultDueDatePlus3 } from './amenity-presets';

export function AssignAmenityModal({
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
  const [applicationId, setApplicationId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [dueDate, setDueDate] = useState(() => defaultDueDatePlus3(manilaToday()));
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!amenity) return;
    setApplicationId(boarders[0] ? String(boarders[0].application_id) : '');
    setQuantity('1');
    setDueDate(defaultDueDatePlus3(manilaToday()));
    setNotes('');
  }, [amenity, boarders]);

  const assign = useMutation({
    mutationFn: () =>
      assignLandlordAmenity(token, propertyId!, amenity!.id, {
        application_id: Number(applicationId),
        quantity: Number(quantity || 1),
        due_date: dueDate || null,
        notes: notes.trim() || null,
      }),
    onSuccess: () => {
      onDone('Amenity assigned');
      onClose();
    },
    onError: err => onError(err.message),
  });

  const total = amenity ? amenity.price * Math.max(Number(quantity || 1), 1) : 0;

  return (
    <Modal open={Boolean(amenity)} title={`Assign ${amenity?.name ?? ''}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <Field label="Boarder" htmlFor="assign-boarder">
          <SelectInput
            id="assign-boarder"
            value={applicationId}
            onChange={e => setApplicationId(e.target.value)}
          >
            {boarders.map(b => (
              <option key={b.application_id} value={b.application_id}>
                {b.boarder_name} ({b.room_title})
              </option>
            ))}
          </SelectInput>
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Quantity" htmlFor="assign-qty">
            <TextInput
              id="assign-qty"
              type="number"
              min="1"
              max="20"
              step="1"
              value={quantity}
              onChange={e => setQuantity(e.target.value)}
            />
          </Field>
          <Field label="Initial charge due date" htmlFor="assign-due">
            <TextInput
              id="assign-due"
              type="date"
              value={dueDate}
              onChange={e => setDueDate(e.target.value)}
            />
          </Field>
        </div>

        <Field label="Note (optional)" htmlFor="assign-note">
          <TextInput
            id="assign-note"
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="e.g., Slot #2 near gate"
          />
        </Field>

        <p className="text-sm text-gray-ink">
          Initial charge: <span className="font-semibold text-ink">{formatPeso(total)}</span>
          {amenity?.billing_model === 'monthly' ? ' · Renews monthly aligned to rent due date' : ''}
        </p>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!applicationId || boarders.length === 0 || assign.isPending}
            onClick={() => assign.mutate()}
          >
            {assign.isPending ? 'Assigning...' : 'Assign & Bill'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function EditSubscriptionModal({
  subscription,
  token,
  onClose,
  onDone,
  onError,
}: {
  subscription: TenancyAmenity | null;
  token: string;
  onClose: () => void;
  onDone: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');

  useEffect(() => {
    if (!subscription) return;
    setPrice(String(subscription.unit_price_snapshot));
    setQuantity(String(subscription.quantity));
  }, [subscription]);

  const update = useMutation({
    mutationFn: () =>
      updateAmenitySubscription(token, subscription!.id, {
        unit_price_snapshot: Number(price),
        quantity: Number(quantity),
      }),
    onSuccess: () => {
      onDone('Subscription updated for future cycles');
      onClose();
    },
    onError: err => onError(err.message),
  });

  return (
    <Modal
      open={Boolean(subscription)}
      title={`Update ${subscription?.amenity_name ?? ''} for ${subscription?.boarder_name ?? ''}`}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Rate per unit (₱)" htmlFor="sub-price">
            <TextInput
              id="sub-price"
              type="number"
              min="0"
              step="0.01"
              value={price}
              onChange={e => setPrice(e.target.value)}
            />
          </Field>
          <Field label="Quantity" htmlFor="sub-qty">
            <TextInput
              id="sub-qty"
              type="number"
              min="1"
              max="20"
              step="1"
              value={quantity}
              onChange={e => setQuantity(e.target.value)}
            />
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={update.isPending} onClick={() => update.mutate()}>
            {update.isPending ? 'Saving...' : 'Save changes'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
