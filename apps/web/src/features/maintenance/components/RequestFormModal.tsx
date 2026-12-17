import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  MAINTENANCE_CATEGORIES,
  MAINTENANCE_LOCATIONS,
  MAINTENANCE_PRIORITIES,
  type MaintenanceCategory,
  type MaintenanceLocation,
  type MaintenancePriority,
  type MaintenanceRequestDetail,
} from '@haven-space/contracts/maintenance';
import { useAuth } from '../../auth/auth-context';
import { Button } from '../../../shared/ui/Button';
import { Field, SelectInput, TextArea, TextInput } from '../../../shared/ui/Field';
import { Modal } from '../../../shared/ui/Modal';
import { createMaintenance } from '../maintenance.api';
import {
  CATEGORY_LABELS,
  LOCATION_LABELS,
  PRIORITY_LABELS,
  URGENT_WARNING,
  validateRequestForm,
  type RequestFormValues,
} from '../maintenance';
import { PhotoPicker } from './PhotoPicker';

const EMPTY: RequestFormValues = {
  title: '',
  category: '',
  categoryOther: '',
  location: '',
  locationDetail: '',
  description: '',
};

export function RequestFormModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (request: MaintenanceRequestDetail) => void;
}) {
  const { token } = useAuth();
  const [values, setValues] = useState(EMPTY);
  const [priority, setPriority] = useState<MaintenancePriority>('medium');
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const submit = useMutation({
    mutationFn: () =>
      createMaintenance(
        token!,
        {
          title: values.title.trim(),
          category: values.category as MaintenanceCategory,
          category_other: values.category === 'other' ? values.categoryOther.trim() : null,
          location: values.location as MaintenanceLocation,
          location_detail: values.location === 'my_room' ? null : values.locationDetail.trim(),
          description: values.description.trim(),
          priority,
        },
        photos
      ),
    onSuccess: request => {
      setValues(EMPTY);
      setPriority('medium');
      setPhotos([]);
      setSubmitError(null);
      onCreated(request);
    },
    onError: error => setSubmitError(error instanceof Error ? error.message : 'Please try again.'),
  });

  const set = <K extends keyof RequestFormValues>(key: K, value: RequestFormValues[K]) =>
    setValues(current => ({ ...current, [key]: value }));

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    const found = validateRequestForm(values);

    setErrors(found);
    if (Object.keys(found).length === 0) submit.mutate();
  }

  return (
    <Modal open={open} title="New Maintenance Request" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Field label="Title" htmlFor="mr-title" error={errors.title}>
          <TextInput
            id="mr-title"
            value={values.title}
            maxLength={120}
            onChange={e => set('title', e.target.value)}
          />
        </Field>

        <Field label="Category" htmlFor="mr-category" error={errors.category}>
          <SelectInput
            id="mr-category"
            value={values.category}
            onChange={e => set('category', e.target.value as RequestFormValues['category'])}
          >
            <option value="">Select a category</option>
            {MAINTENANCE_CATEGORIES.map(value => (
              <option key={value} value={value}>
                {CATEGORY_LABELS[value]}
              </option>
            ))}
          </SelectInput>
        </Field>
        {values.category === 'other' ? (
          <Field
            label="Describe the category"
            htmlFor="mr-category-other"
            error={errors.categoryOther}
          >
            <TextInput
              id="mr-category-other"
              value={values.categoryOther}
              onChange={e => set('categoryOther', e.target.value)}
            />
          </Field>
        ) : null}

        <Field label="Issue location" htmlFor="mr-location" error={errors.location}>
          <SelectInput
            id="mr-location"
            value={values.location}
            onChange={e => set('location', e.target.value as RequestFormValues['location'])}
          >
            <option value="">Select a location</option>
            {MAINTENANCE_LOCATIONS.map(value => (
              <option key={value} value={value}>
                {LOCATION_LABELS[value]}
              </option>
            ))}
          </SelectInput>
        </Field>
        {values.location && values.location !== 'my_room' ? (
          <Field
            label="Location details"
            htmlFor="mr-location-detail"
            error={errors.locationDetail}
          >
            <TextInput
              id="mr-location-detail"
              placeholder="e.g. second floor, near the stairs"
              value={values.locationDetail}
              onChange={e => set('locationDetail', e.target.value)}
            />
          </Field>
        ) : null}

        <Field label="Description" htmlFor="mr-description" error={errors.description}>
          <TextArea
            id="mr-description"
            rows={4}
            value={values.description}
            onChange={e => set('description', e.target.value)}
          />
        </Field>

        <div>
          <span className="mb-1.5 block text-sm font-semibold text-ink">Photos (optional)</span>
          <PhotoPicker files={photos} onChange={setPhotos} onError={setPhotoError} />
          {photoError ? <p className="mt-1 text-xs text-error-ink">{photoError}</p> : null}
        </div>

        <Field label="Priority" htmlFor="mr-priority">
          <SelectInput
            id="mr-priority"
            value={priority}
            onChange={e => setPriority(e.target.value as MaintenancePriority)}
          >
            {MAINTENANCE_PRIORITIES.map(value => (
              <option key={value} value={value}>
                {PRIORITY_LABELS[value]}
              </option>
            ))}
          </SelectInput>
        </Field>
        {priority === 'urgent' ? (
          <p
            role="alert"
            className="rounded-xl border border-critical-border bg-critical-tint px-3 py-2 text-sm text-critical-ink"
          >
            {URGENT_WARNING}
          </p>
        ) : null}

        {submitError ? (
          <p role="alert" className="text-sm text-error-ink">
            {submitError}
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={onClose} disabled={submit.isPending}>
            Cancel
          </Button>
          <Button type="submit" disabled={submit.isPending}>
            {submit.isPending ? 'Submitting…' : 'Submit Request'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
