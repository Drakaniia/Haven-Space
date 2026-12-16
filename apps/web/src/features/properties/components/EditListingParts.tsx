import type { ChangeEvent, Dispatch, ReactNode, SetStateAction } from 'react';
import { Card } from '../../../shared/ui/Card';
import { ErrorState } from '../../../shared/ui/ErrorState';
import { Icon } from '../../../shared/ui/Icon';

export const AMENITY_OPTIONS = [
  'WiFi',
  'Air conditioning',
  'Kitchen',
  'Laundry',
  'Parking',
  'CCTV',
  'Furnished',
  'Study area',
];

/**
 * One titled block of the edit form. Sections carry their own heading and sit
 * inside a `divide-y` parent, so a long form reads as a few scannable groups
 * instead of one undifferentiated column of inputs.
 */
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="py-6 first:pt-0 last:pb-0">
      <h2 className="text-base font-semibold tracking-tight text-ink">{title}</h2>
      <div className="mt-5 grid gap-5">{children}</div>
    </section>
  );
}

/**
 * Selectable amenity pill. `aria-pressed` carries the state for assistive tech;
 * the filled fill and the check mark carry it visually, so selection never
 * depends on colour alone.
 */
export function AmenityToggle({
  label,
  selected,
  onToggle,
}: {
  label: string;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onToggle}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors duration-100 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 active:scale-[0.97] ${
        selected
          ? 'border-primary-strong bg-primary-strong text-white'
          : 'border-border-strong bg-surface text-gray-ink hover:border-primary hover:bg-mint hover:text-primary'
      }`}
    >
      {selected ? <Icon name="check" size={14} /> : null}
      {label}
    </button>
  );
}

export function EditListingPhotosCard({
  photoError,
  uploading,
  handlePhotos,
  photos,
  photosToDelete,
  setPhotosToDelete,
}: {
  photoError: string | null;
  uploading: boolean;
  handlePhotos: (e: ChangeEvent<HTMLInputElement>) => void;
  photos: string[];
  photosToDelete: string[];
  setPhotosToDelete: Dispatch<SetStateAction<string[]>>;
}) {
  return (
    <Card className="mt-6">
      <div className="flex items-start gap-3">
        <Icon name="photo" size={22} className="mt-0.5 shrink-0" />
        <div>
          <h2 className="text-base font-semibold tracking-tight text-ink">Photos</h2>
          <p className="mt-1 text-sm text-gray-ink">
            Add clear photos of the property. Uploads save as soon as they finish.
          </p>
        </div>
      </div>

      {photoError ? (
        <div className="mt-4">
          <ErrorState message={photoError} />
        </div>
      ) : null}

      <label className="mt-4 block cursor-pointer rounded-xl border border-dashed border-border-strong p-5 text-center text-sm text-gray-ink transition-colors hover:border-primary hover:bg-mint focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
        {uploading ? 'Uploading…' : 'Choose photos to upload (jpg/png/webp/gif, max 5 MB each)'}
        <input type="file" accept="image/*" multiple className="hidden" onChange={handlePhotos} />
      </label>

      {photos.length > 0 ? (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map(photo => (
            <li key={photo} className="relative overflow-hidden rounded-xl border border-border">
              <img src={photo} alt="" className="h-24 w-full object-cover" />
              {photosToDelete.includes(photo) ? (
                <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-medium text-white">
                  Will delete
                </span>
              ) : (
                <button
                  type="button"
                  aria-label="Mark photo for deletion"
                  className="absolute right-1 top-1 rounded-full bg-surface/90 px-2 py-0.5 text-xs transition-all duration-100 ease-out hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 active:scale-[0.94]"
                  onClick={() => setPhotosToDelete(list => [...list, photo])}
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
