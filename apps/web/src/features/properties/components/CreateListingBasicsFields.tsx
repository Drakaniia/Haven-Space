import { Field, SelectInput, TextArea, TextInput } from '../../../shared/ui/Field';
import { MAX_ROOMS_PER_LISTING } from '../../rooms/room-drafts';

interface CreateListingBasics {
  propertyName: string;
  propertyType: string;
  genderPreference: string;
  propertyDescription: string;
  propertyPrice: string;
  propertyDeposit: string;
  propertyRooms: string;
  propertyCapacity: string;
}

export function CreateListingBasicsFields({
  form,
  set,
  syncRoomDefaults,
  roomCountHint,
  changeRoomCount,
}: {
  form: CreateListingBasics;
  set: (key: keyof CreateListingBasics, value: string) => void;
  syncRoomDefaults: (
    key: 'propertyPrice' | 'propertyDeposit' | 'propertyCapacity',
    previous: string,
    value: string
  ) => void;
  roomCountHint: boolean;
  changeRoomCount: (value: string) => void;
}) {
  return (
    <>
      <Field label="Property name" htmlFor="propertyName">
        <TextInput
          id="propertyName"
          required
          value={form.propertyName}
          onChange={e => set('propertyName', e.target.value)}
        />
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Property type" htmlFor="propertyType">
          <SelectInput
            id="propertyType"
            value={form.propertyType}
            onChange={e => set('propertyType', e.target.value)}
          >
            <option value="boarding-house">Boarding house</option>
            <option value="apartment">Apartment</option>
            <option value="dormitory">Dormitory</option>
          </SelectInput>
        </Field>
        <Field label="Gender preference" htmlFor="genderPreference">
          <SelectInput
            id="genderPreference"
            value={form.genderPreference}
            onChange={e => set('genderPreference', e.target.value)}
          >
            <option value="any">Any</option>
            <option value="male">Male only</option>
            <option value="female">Female only</option>
          </SelectInput>
        </Field>
      </div>

      <Field label="Description" htmlFor="propertyDescription">
        <TextArea
          id="propertyDescription"
          rows={4}
          required
          value={form.propertyDescription}
          onChange={e => set('propertyDescription', e.target.value)}
        />
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Monthly rent (₱)" htmlFor="propertyPrice">
          <TextInput
            id="propertyPrice"
            type="number"
            min={0}
            required
            value={form.propertyPrice}
            onChange={e => {
              const value = e.target.value;
              const previous = form.propertyPrice;
              set('propertyPrice', value);
              syncRoomDefaults('propertyPrice', previous, value);
            }}
          />
        </Field>
        <Field label="Deposit (₱)" htmlFor="propertyDeposit">
          <TextInput
            id="propertyDeposit"
            type="number"
            min={0}
            required
            value={form.propertyDeposit}
            onChange={e => {
              const value = e.target.value;
              const previous = form.propertyDeposit;
              set('propertyDeposit', value);
              syncRoomDefaults('propertyDeposit', previous, value);
            }}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Field
          label="Number of rooms"
          htmlFor="propertyRooms"
          error={
            roomCountHint
              ? `Maximum ${MAX_ROOMS_PER_LISTING} rooms at a time — add more from the edit page.`
              : null
          }
        >
          <TextInput
            id="propertyRooms"
            type="number"
            min={1}
            max={MAX_ROOMS_PER_LISTING}
            required
            value={form.propertyRooms}
            onChange={e => changeRoomCount(e.target.value)}
          />
        </Field>
        <div>
          <Field label="Capacity per room (default)" htmlFor="propertyCapacity">
            <TextInput
              id="propertyCapacity"
              type="number"
              min={1}
              required
              value={form.propertyCapacity}
              onChange={e => {
                const value = e.target.value;
                const previous = form.propertyCapacity;
                set('propertyCapacity', value);
                syncRoomDefaults('propertyCapacity', previous, value);
              }}
            />
          </Field>
          <p className="mt-1 text-xs text-gray-ink">Starting capacity for every new room above.</p>
        </div>
      </div>
    </>
  );
}
