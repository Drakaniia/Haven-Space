import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Icon } from '../../../shared/ui/Icon';

export interface CardPill {
  label: string;
  /** Tailwind background class for the pill's status dot. */
  dot: string;
}

export interface PropertyFact {
  icon: string;
  label: string;
}

/** Status pill that floats on the photo: a dot plus the word, never colour alone. */
export function PhotoPill({ pill }: { pill: CardPill }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-surface/92 px-2 py-0.5 text-xs font-semibold text-ink shadow-card">
      <span className={`h-1.5 w-1.5 rounded-full ${pill.dot}`} aria-hidden="true" />
      {pill.label}
    </span>
  );
}

export function CardPhoto({
  imageUrl,
  className,
}: {
  imageUrl?: string | null;
  className: string;
}) {
  return (
    <div className={`relative shrink-0 overflow-hidden bg-mint ${className}`}>
      {imageUrl ? (
        <img src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <span
          aria-hidden="true"
          className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-primary"
        >
          <Icon name="buildingOffice" size={28} />
          <span className="text-xs font-medium text-primary-dark">No photo yet</span>
        </span>
      )}
    </div>
  );
}

/**
 * Photo-led tile for the landlord's own grid. The photo carries the status; the
 * body leads with name and address, then how full the house is (a bar, not just
 * a sentence), then the remaining facts in a compact two-column list.
 */
export function PropertyTile({
  title,
  propertyId,
  imageUrl,
  pill,
  badge,
  address,
  facts,
  note,
  occupancy,
  actions,
}: {
  title: string;
  propertyId?: number;
  imageUrl?: string | null;
  pill: CardPill;
  badge?: string;
  address: string;
  facts: PropertyFact[];
  note?: string;
  occupancy?: { occupied: number; total: number };
  actions?: ReactNode;
}) {
  const total = Math.max(Number(occupancy?.total ?? 0), 0);
  const occupied = Math.max(Number(occupancy?.occupied ?? 0), 0);
  const ratio = total > 0 ? Math.min(occupied / total, 1) : 0;
  // The occupancy fact is drawn as the bar; the rest stay as a list.
  const listed = facts.filter(fact => fact.icon !== 'users');
  const occupancyFact = facts.find(fact => fact.icon === 'users');

  return (
    <li className="press-card relative flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-card focus-within:ring-2 focus-within:ring-primary/30">
      <div className="relative">
        <CardPhoto imageUrl={imageUrl} className="aspect-[16/10] w-full" />
        <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          <PhotoPill pill={pill} />
          {badge ? (
            <span className="rounded-md bg-warning-tint px-2 py-0.5 text-xs font-semibold text-warning-ink shadow-card">
              {badge}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0">
          <h3 className="line-clamp-2 font-display text-lg font-medium leading-snug tracking-[-0.01em] text-ink">
            {propertyId ? (
              <Link
                to="/landlord/properties/$id"
                params={{ id: String(propertyId) }}
                className="after:absolute after:inset-0 hover:text-primary focus-visible:outline-none"
              >
                {title}
              </Link>
            ) : (
              title
            )}
          </h3>
          <p className="mt-1 flex items-center gap-1 text-sm text-gray-ink">
            <Icon name="pin" size={14} className="shrink-0" />
            <span className="truncate">{address}</span>
          </p>
        </div>

        {occupancyFact ? (
          <div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-ink">{occupancyFact.label}</span>
              {total > 0 ? (
                <span className="text-gray-ink tabular">{Math.round(ratio * 100)}%</span>
              ) : null}
            </div>
            <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-subtle">
              <div
                className="h-full rounded-full bg-primary-strong"
                style={{ width: `${ratio * 100}%` }}
              />
            </div>
          </div>
        ) : null}

        <ul
          aria-label={`Facts for ${title}`}
          className="mt-auto grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-border pt-3 text-xs text-gray-ink"
        >
          {listed.map(fact => (
            <li key={fact.label} className="flex min-w-0 items-center gap-1.5">
              <Icon name={fact.icon} size={13} className="shrink-0 text-muted" />
              <span className="truncate tabular">{fact.label}</span>
            </li>
          ))}
        </ul>

        {note || actions ? (
          <div className="flex items-center justify-between gap-2">
            {note ? <p className="text-xs text-muted">{note}</p> : <span />}
            {/* Sits above the title's stretched link so the button stays clickable. */}
            {actions ? <div className="relative z-10">{actions}</div> : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}
