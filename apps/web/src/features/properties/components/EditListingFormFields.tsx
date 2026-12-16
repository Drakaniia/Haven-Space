import type { Dispatch, SetStateAction } from 'react';
import { Link } from '@tanstack/react-router';
import { LocationPicker } from '../../rooms/components/LocationPicker';
import { Field, SelectInput, TextArea, TextInput } from '../../../shared/ui/Field';
import {
  LISTING_STATUS_OPTIONS,
  MIN_STAY_OPTIONS,
  sharedPricingState,
  sharedPricingSummary,
  toListingStatusValue,
  type ListingStatusValue,
} from '../listing-status';
import { AMENITY_OPTIONS, AmenityToggle, FormSection } from './EditListingParts';

export interface EditListingFormState {
  name: string;
  type: string;
  gender_preference: string;
  min_stay: string;
  description: string;
  price: string;
  deposit: string;
  address: string;
  city: string;
  province: string;
  status: ListingStatusValue;
  latitude: number | null;
  longitude: number | null;
}

export function EditListingFormFields({
  form,
  setForm,
  set,
  sharedPricing,
  setSharedPricing,
  pricing,
  propertyId,
  needsVerification,
  amenities,
  toggleAmenity,
  moderationHint,
}: {
  form: EditListingFormState;
  setForm: Dispatch<SetStateAction<EditListingFormState>>;
  set: <K extends keyof EditListingFormState>(key: K, value: EditListingFormState[K]) => void;
  sharedPricing: boolean;
  setSharedPricing: (shared: boolean) => void;
  pricing: ReturnType<typeof sharedPricingState>;
  propertyId: number;
  needsVerification: boolean;
  amenities: string[];
  toggleAmenity: (amenity: string) => void;
  moderationHint: string | null;
}) {
  return (
    <>
      <FormSection title="Basic information">
        <Field label="Property name" htmlFor="name">
          <TextInput
            id="name"
            required
            value={form.name}
            onChange={e => set('name', e.target.value)}
          />
        </Field>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label="Property type" htmlFor="type">
            <SelectInput id="type" value={form.type} onChange={e => set('type', e.target.value)}>
              <option value="boarding-house">Boarding house</option>
              <option value="apartment">Apartment</option>
              <option value="dormitory">Dormitory</option>
            </SelectInput>
          </Field>
          <Field label="Gender preference" htmlFor="gender_preference">
            <SelectInput
              id="gender_preference"
              value={form.gender_preference}
              onChange={e => set('gender_preference', e.target.value)}
            >
              <option value="any">Any</option>
              <option value="male">Male only</option>
              <option value="female">Female only</option>
            </SelectInput>
          </Field>
        </div>

        <Field label="Minimum stay" htmlFor="min_stay">
          <SelectInput
            id="min_stay"
            value={form.min_stay}
            onChange={e => set('min_stay', e.target.value)}
          >
            {MIN_STAY_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
            {!MIN_STAY_OPTIONS.some(opt => opt.value === form.min_stay) ? (
              <option value={form.min_stay}>{form.min_stay}</option>
            ) : null}
          </SelectInput>
        </Field>

        <Field label="Description" htmlFor="description">
          <TextArea
            id="description"
            rows={6}
            required
            className="resize-y leading-relaxed"
            value={form.description}
            onChange={e => set('description', e.target.value)}
          />
        </Field>
      </FormSection>

      <FormSection title="Pricing">
        <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
          <input
            type="checkbox"
            checked={sharedPricing}
            onChange={e => setSharedPricing(e.target.checked)}
            className="h-4 w-4 accent-[var(--color-primary)]"
          />
          Same rent and deposit for every room
        </label>

        {sharedPricing ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field label="Monthly rent (₱)" htmlFor="price">
              <TextInput
                id="price"
                type="number"
                min={0}
                required
                value={form.price}
                onChange={e => set('price', e.target.value)}
              />
            </Field>
            <Field label="Deposit (₱)" htmlFor="deposit">
              <TextInput
                id="deposit"
                type="number"
                min={0}
                required
                value={form.deposit}
                onChange={e => set('deposit', e.target.value)}
              />
            </Field>
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-subtle px-4 py-3">
            <p className="text-sm text-ink">{sharedPricingSummary(pricing)}</p>
            <Link
              to="/landlord/properties/$id/rooms"
              params={{ id: String(propertyId) }}
              className="mt-1 inline-block text-sm text-primary hover:underline"
            >
              Manage rooms →
            </Link>
          </div>
        )}

        {/* The promise R3 makes, in the landlord's own words. */}
        <p className="text-xs text-gray-ink">
          Changing these values never rewrites an existing room&apos;s rent — they are the default
          for rooms you add later.
        </p>
      </FormSection>

      <FormSection title="Location">
        <LocationPicker
          value={
            form.latitude !== null && form.longitude !== null
              ? { latitude: form.latitude, longitude: form.longitude }
              : null
          }
          disabled={needsVerification}
          onChange={point =>
            setForm(f => ({ ...f, latitude: point.latitude, longitude: point.longitude }))
          }
          onAddress={address =>
            setForm(f => ({
              ...f,
              address: address.street || f.address,
              city: address.city || f.city,
              province: address.province || f.province,
            }))
          }
        />

        <Field label="Street address" htmlFor="address">
          <TextInput
            id="address"
            required
            value={form.address}
            onChange={e => set('address', e.target.value)}
          />
        </Field>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label="City" htmlFor="city">
            <TextInput
              id="city"
              required
              value={form.city}
              onChange={e => set('city', e.target.value)}
            />
          </Field>
          <Field label="Province" htmlFor="province">
            <TextInput
              id="province"
              required
              value={form.province}
              onChange={e => set('province', e.target.value)}
            />
          </Field>
        </div>
      </FormSection>

      <FormSection title="Amenities">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Amenities">
          {AMENITY_OPTIONS.map(amenity => (
            <AmenityToggle
              key={amenity}
              label={amenity}
              selected={amenities.includes(amenity)}
              onToggle={() => toggleAmenity(amenity)}
            />
          ))}
        </div>
      </FormSection>

      <FormSection title="Listing status">
        <div className="max-w-xs">
          <SelectInput
            id="status"
            aria-label="Listing status"
            value={form.status}
            onChange={e => set('status', toListingStatusValue(e.target.value))}
          >
            {LISTING_STATUS_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>
        </div>

        {moderationHint ? <p className="text-sm text-gray-ink">{moderationHint}</p> : null}
      </FormSection>
    </>
  );
}
