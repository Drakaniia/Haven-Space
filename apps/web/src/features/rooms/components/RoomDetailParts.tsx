import { useState, type ReactNode } from 'react';
import type { RoomDetail } from '@haven-space/contracts/listings';
import { Icon } from '../../../shared/ui/Icon';
import { roomStatusLabel } from './detail-helpers';

export const PLACEHOLDER_IMAGE = '/assets/images/placeholder-room.svg';

/** Status-badge key for a room's tenant-facing label (Available / Limited / Full / Maintenance). */
export function roomTone(room: RoomDetail): string {
  const { label } = roomStatusLabel(room);
  if (label === 'Available') return 'available';
  if (label === 'Limited') return 'pending';
  if (label === 'Full') return 'rejected';
  return 'maintenance';
}

export function listingBadge(badge: string): { status: string; label: string; icon?: string } {
  const key = badge.toLowerCase();
  if (key === 'verified')
    return { status: 'verified', label: 'Verified property', icon: 'shieldCheck' };
  if (key === 'new') return { status: 'submitted', label: 'New listing' };
  if (key === 'promo') return { status: 'pending', label: 'Promo' };
  return { status: key, label: badge };
}

/**
 * Photo gallery that is honest about what it has: no photos renders a quiet
 * "no photos yet" panel instead of a stock image; one photo renders alone; many
 * get arrows, a counter and a thumbnail strip.
 */
export function Gallery({ images, title }: { images: string[]; title: string }) {
  const [current, setCurrent] = useState(0);
  const count = images.length;

  if (count === 0) {
    return (
      <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border-strong bg-subtle text-center sm:aspect-[21/9]">
        <Icon name="photo" size={28} className="text-muted" />
        <p className="text-sm font-medium text-gray-ink">No photos yet</p>
        <p className="max-w-xs text-xs text-muted">
          The landlord hasn&apos;t added photos of this property.
        </p>
      </div>
    );
  }

  const index = Math.min(current, count - 1);
  const go = (delta: number) => setCurrent(i => (i + delta + count) % count);

  return (
    <div>
      <div
        className="relative overflow-hidden rounded-2xl bg-subtle"
        onKeyDown={e => {
          if (count < 2) return;
          if (e.key === 'ArrowLeft') go(-1);
          if (e.key === 'ArrowRight') go(1);
        }}
      >
        <img
          src={images[index]}
          alt={`${title} — photo ${index + 1} of ${count}`}
          className="aspect-[4/3] w-full object-cover sm:aspect-[16/9] lg:aspect-[2/1]"
          onError={e => {
            e.currentTarget.src = PLACEHOLDER_IMAGE;
          }}
        />
        {count > 1 ? (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Previous photo"
              className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-surface/95 text-ink shadow-card transition-[background-color,transform] duration-150 hover:bg-surface active:scale-[0.94]"
            >
              <Icon name="chevronLeft" size={22} />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Next photo"
              className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-surface/95 text-ink shadow-card transition-[background-color,transform] duration-150 hover:bg-surface active:scale-[0.94]"
            >
              <Icon name="chevronRight" size={22} />
            </button>
            <span className="tabular absolute bottom-3 right-3 rounded-md bg-ink/70 px-2 py-0.5 text-xs font-medium text-cream">
              {index + 1} / {count}
            </span>
          </>
        ) : null}
      </div>

      {count > 1 ? (
        <div
          className="mt-3 flex gap-2 overflow-x-auto pb-1"
          role="group"
          aria-label="Choose a photo"
        >
          {images.map((image, i) => (
            <button
              key={image + i}
              type="button"
              onClick={() => setCurrent(i)}
              aria-label={`View photo ${i + 1}`}
              aria-current={i === index ? 'true' : undefined}
              className={`h-16 w-20 shrink-0 overflow-hidden rounded-lg border-2 transition-[opacity,border-color] duration-150 sm:h-[72px] sm:w-24 ${
                i === index
                  ? 'border-primary opacity-100'
                  : 'border-transparent opacity-70 hover:opacity-100'
              }`}
            >
              <img
                src={image}
                alt=""
                className="h-full w-full object-cover"
                onError={e => {
                  e.currentTarget.src = PLACEHOLDER_IMAGE;
                }}
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function DetailSection({
  title,
  id,
  aside,
  children,
}: {
  title: string;
  id?: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-label={title} className="scroll-mt-24">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[1.5rem] font-medium leading-tight tracking-[-0.015em] text-ink">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Fact({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <div className="min-w-0 border-border [&:nth-child(n+3)]:border-t sm:[&:nth-child(n+3)]:border-t-0">
      <dt className="flex items-center gap-1.5 text-xs text-gray-ink">
        <Icon name={icon} size={14} className="shrink-0 text-primary" />
        {label}
      </dt>
      <dd className="mt-1 text-sm font-semibold text-ink">{value}</dd>
    </div>
  );
}

export function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-gray-ink">{label}</dt>
      <dd className="text-right font-medium text-ink">{value}</dd>
    </div>
  );
}

export function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-[background-color,border-color,color] duration-150 ${
        active
          ? 'border-primary/40 bg-mint text-primary-dark'
          : 'border-border bg-surface text-gray-ink hover:border-border-strong hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}
