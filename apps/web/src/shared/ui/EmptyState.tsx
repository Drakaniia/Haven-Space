import type { ReactNode } from 'react';
import { Icon } from './Icon';

/**
 * Empty state. `icon` and `action` are optional so existing call sites are
 * unaffected; `action` exists so a real CTA lives here instead of being smuggled
 * into the `description` string (see `landlord-apple-ui-restructure` R25).
 */
export function EmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description?: ReactNode;
  /** Optional leading icon (e.g. `'list'`), rendered in a soft mint disc. */
  icon?: string;
  /** Optional call to action, centred below the copy. */
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border-strong bg-subtle/40 px-6 py-10 text-center">
      {icon ? (
        <span className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-xl border border-primary/15 bg-mint text-primary">
          <Icon name={icon} size={22} />
        </span>
      ) : null}
      <p className="font-display text-xl font-medium tracking-[-0.01em] text-ink">{title}</p>
      {description ? (
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-gray-ink">{description}</p>
      ) : null}
      {action ? <div className="mt-6 flex justify-center">{action}</div> : null}
    </div>
  );
}
