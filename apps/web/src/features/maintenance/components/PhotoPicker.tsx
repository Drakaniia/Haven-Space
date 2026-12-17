import { useEffect, useMemo, useRef } from 'react';
import type { MaintenancePhoto } from '@haven-space/contracts/maintenance';
import { AuthedImage, AuthedLink } from '../../files/AuthedFile';
import { MAX_PHOTOS, validatePhotos } from '../maintenance';

/** Server photos: private URLs, so always through the authed components. */
export function PhotoGrid({ photos }: { photos: MaintenancePhoto[] }) {
  if (photos.length === 0) return null;

  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {photos.map(photo => (
        <AuthedLink key={photo.id} href={photo.url} aria-label="Open photo">
          <AuthedImage
            src={photo.url}
            alt={photo.file_name ?? 'Maintenance photo'}
            className="h-20 w-20 rounded-lg border border-border object-cover"
          />
        </AuthedLink>
      ))}
    </div>
  );
}

/** Local file picker with previews (blob URLs) and per-photo remove. */
export function PhotoPicker({
  files,
  onChange,
  onError,
  label = 'Add photos',
}: {
  files: File[];
  onChange: (files: File[]) => void;
  onError: (message: string | null) => void;
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const previews = useMemo(() => files.map(file => URL.createObjectURL(file)), [files]);

  useEffect(() => () => previews.forEach(src => URL.revokeObjectURL(src)), [previews]);

  function pick(list: FileList | null) {
    const incoming = Array.from(list ?? []);

    if (input.current) input.current.value = '';
    if (incoming.length === 0) return;

    const error = validatePhotos(files.length, incoming);

    onError(error);
    if (!error) onChange([...files, ...incoming]);
  }

  return (
    <div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="sr-only"
        aria-label={label}
        onChange={event => pick(event.target.files)}
      />
      <div className="flex flex-wrap items-center gap-2">
        {previews.map((src, index) => (
          <div key={src} className="relative">
            <img
              src={src}
              alt={`Selected photo ${index + 1}`}
              className="h-16 w-16 rounded-lg border border-border object-cover"
            />
            <button
              type="button"
              aria-label={`Remove photo ${index + 1}`}
              onClick={() => onChange(files.filter((_, i) => i !== index))}
              className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-xs text-cream"
            >
              ×
            </button>
          </div>
        ))}
        {files.length < MAX_PHOTOS ? (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="h-16 rounded-lg border border-dashed border-border-strong px-3 text-sm font-semibold text-primary hover:bg-mint/60"
          >
            + {label}
          </button>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-gray-ink">Up to 5 photos, JPG, PNG or WebP, 5MB each.</p>
    </div>
  );
}
