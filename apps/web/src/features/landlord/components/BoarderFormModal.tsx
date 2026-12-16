import type { Dispatch, FormEvent, SetStateAction } from 'react';
import { Button } from '../../../shared/ui/Button';
import { Field, SelectInput, TextInput } from '../../../shared/ui/Field';
import { Modal } from '../../../shared/ui/Modal';
import { formatPeso } from '../../payments/payments';
import type { BoarderForm } from '../boarders';
import type { LandlordRoom } from '@haven-space/contracts/landlord';

export function BoarderFormModal({
  modalOpen,
  setModalOpen,
  form,
  setForm,
  handleSubmit,
  availableRooms,
  rooms,
  save,
}: {
  modalOpen: boolean;
  setModalOpen: (open: boolean) => void;
  form: BoarderForm;
  setForm: Dispatch<SetStateAction<BoarderForm>>;
  handleSubmit: (event: FormEvent) => void;
  availableRooms: LandlordRoom[];
  rooms: { isLoading: boolean };
  save: { isPending: boolean };
}) {
  return (
    <Modal
      open={modalOpen}
      title={form.id === null ? 'Add boarder' : 'Edit boarder'}
      onClose={() => setModalOpen(false)}
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="First name" htmlFor="first_name">
            <TextInput
              id="first_name"
              required
              autoComplete="off"
              value={form.first_name}
              onChange={e => setForm(f => ({ ...f, first_name: e.target.value }))}
            />
          </Field>
          <Field label="Last name" htmlFor="last_name">
            <TextInput
              id="last_name"
              required
              autoComplete="off"
              value={form.last_name}
              onChange={e => setForm(f => ({ ...f, last_name: e.target.value }))}
            />
          </Field>
        </div>
        <Field label="Email" htmlFor="email">
          <TextInput
            id="email"
            type="email"
            required
            autoComplete="off"
            value={form.email}
            onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
          />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Room" htmlFor="room_id">
            <SelectInput
              id="room_id"
              required
              value={form.room_id}
              onChange={e => setForm(f => ({ ...f, room_id: e.target.value }))}
            >
              <option value="">Select a room</option>
              {availableRooms.map(room => (
                <option key={room.id} value={room.id}>
                  {room.room_number} — {formatPeso(room.price)} ({room.status})
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label="Move-in date" htmlFor="move_in_date">
            <TextInput
              id="move_in_date"
              type="date"
              value={form.move_in_date}
              onChange={e => setForm(f => ({ ...f, move_in_date: e.target.value }))}
            />
          </Field>
        </div>
        {form.id === null && availableRooms.length === 0 && !rooms.isLoading ? (
          <p className="text-sm text-warning-ink">
            Every room in this property is occupied. Free up or add a room before adding a boarder.
          </p>
        ) : null}
        <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : form.id === null ? 'Add boarder' : 'Save changes'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
