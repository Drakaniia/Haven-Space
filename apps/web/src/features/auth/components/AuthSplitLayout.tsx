import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Icon } from '../../../shared/ui/Icon';

/** Canonical auth artwork (spec `auth-hero-map-locale`): real animated vector SVG. */
export const AUTH_PANEL_IMAGE = '/assets/images/public/login_hero.svg';

/** Describes the artwork's baked-in headline for screen readers. */
export const AUTH_PANEL_IMAGE_ALT =
  'Find your haven, right next door. Verified boarding houses near you, managed by trusted landlords.';

/** Shared crisp-surface input tweak for auth screens, matching the refined system. */
export const AUTH_INPUT_CLASS =
  '!rounded-lg !border-border-strong !bg-surface !px-3 !py-2 !text-[0.9375rem] !shadow-[inset_0_1px_1px_rgb(28_32_25/0.03)] hover:!border-ink/35 focus:!border-primary';

/** Shared primary CTA styling for auth screens. */
export const AUTH_SUBMIT_CLASS = '!h-10 !rounded-lg !text-[0.9375rem]';

/**
 * Two-panel auth frame: atmospheric artwork pinned on the left (desktop only) that softly
 * dissolves into a warm cream/sage canvas on the right. Every auth screen names itself once
 * with `title`; `subtitle` says what happens next; `footer` holds cross-links.
 */
export function AuthSplitLayout({
  title,
  subtitle,
  image = AUTH_PANEL_IMAGE,
  imageAlt = AUTH_PANEL_IMAGE_ALT,
  children,
  footer,
}: {
  title: string;
  subtitle?: ReactNode;
  /** Left-panel artwork. Override only if a page genuinely needs different art. */
  image?: string;
  /** Describes the artwork for screen readers. */
  imageAlt?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div
      className="relative flex min-h-screen overflow-x-clip bg-[#f8f6ee]"
      style={{
        backgroundImage:
          'radial-gradient(ellipse 62% 85% at 24% 48%, rgb(198 222 183 / 0.42), transparent 70%), radial-gradient(ellipse 46% 42% at 96% 96%, rgb(194 219 180 / 0.4), transparent 68%), linear-gradient(108deg, #eaf1e2 0%, #f5f5eb 46%, #faf8f0 74%, #f6f6ec 100%)',
      }}
    >
      {/* Left atmospheric artwork panel (desktop only).
          Pinned with `fixed` so long forms (e.g. landlord signup) scroll smoothly past it
          without ever re-cropping or showing a hard vertical seam. Sizing the image by
          viewport height (`h-full w-auto max-w-none`) keeps the full vertical composition
          (headline + rolling hills) intact even on wide/short screens, while the soft mask
          dissolves its right edge seamlessly into the atmospheric sage-cream canvas. */}
      <div className="pointer-events-none fixed inset-y-0 left-0 hidden w-[58%] overflow-hidden lg:block">
        <img
          src={image}
          alt={imageAlt}
          fetchPriority="high"
          className="h-full w-auto max-w-none object-cover object-left"
          style={{
            maskImage:
              'linear-gradient(to right, black 0%, black 58%, rgb(0 0 0 / 0.72) 73%, rgb(0 0 0 / 0.25) 87%, transparent 99%)',
            WebkitMaskImage:
              'linear-gradient(to right, black 0%, black 58%, rgb(0 0 0 / 0.72) 73%, rgb(0 0 0 / 0.25) 87%, transparent 99%)',
          }}
        />
      </div>

      {/* Subtle rolling sage hills tucked into the bottom-right corner to echo the hero art. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 420 180"
        preserveAspectRatio="none"
        className="pointer-events-none fixed bottom-0 right-0 hidden h-36 w-[360px] lg:block"
      >
        <defs>
          <linearGradient id="auth-hill-back" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#d9e7cf" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#b8d2a9" stopOpacity="0.42" />
          </linearGradient>
          <linearGradient id="auth-hill-front" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#e1edd8" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#c3dab4" stopOpacity="0.5" />
          </linearGradient>
        </defs>
        <path
          d="M40 180 C125 130, 195 162, 290 112 C345 84, 385 74, 420 58 L420 180 Z"
          fill="url(#auth-hill-back)"
        />
        <path d="M150 180 C235 148, 310 156, 420 102 L420 180 Z" fill="url(#auth-hill-front)" />
      </svg>

      {/* Right form panel — safe vertical padding so short viewports scroll instead of clipping */}
      <main className="relative z-10 flex min-h-screen w-full items-start justify-center px-4 py-8 sm:px-8 sm:py-10 lg:ml-[48%] lg:w-[52%] lg:items-center lg:px-10">
        <div className="rise-in my-auto w-full max-w-[408px] rounded-2xl border border-border bg-surface/95 p-6 shadow-lift sm:p-7">
          <Link
            to="/"
            className="mb-5 inline-flex items-center gap-2 rounded-lg sm:mb-6"
            aria-label="Haven Space home"
          >
            <img
              src="/assets/images/Haven_Space_Logo.png"
              alt=""
              className="h-7 w-7 object-contain"
            />
            <span className="font-display text-[1.0625rem] font-semibold tracking-[-0.01em] text-ink">
              Haven Space
            </span>
          </Link>
          <div>
            <h1 className="font-display text-[1.75rem] font-bold leading-[1.12] tracking-[-0.02em] text-ink sm:text-[2rem]">
              {title}
            </h1>
            {subtitle ? (
              <p className="mt-1.5 text-[0.875rem] leading-relaxed text-gray-ink">{subtitle}</p>
            ) : null}
          </div>
          <div className="mt-5">{children}</div>
          {footer ? (
            <div className="mt-5 text-center text-[0.8125rem] text-gray-ink">{footer}</div>
          ) : null}
        </div>
      </main>
    </div>
  );
}

export function GoogleButton({
  onClick,
  label = 'Continue with Google',
  disabled = false,
  loading = false,
}: {
  onClick: () => void;
  label?: string;
  disabled?: boolean;
  loading?: boolean;
}) {
  const isDisabled = disabled || loading;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isDisabled}
      aria-busy={loading}
      className={`flex h-10 w-full items-center justify-center gap-2.5 rounded-lg border px-4 text-[0.875rem] font-semibold transition-[background-color,border-color,box-shadow,transform] duration-150 active:scale-[0.985] motion-reduce:active:scale-100 ${
        isDisabled
          ? 'cursor-not-allowed border-border bg-subtle text-muted shadow-none'
          : 'border-border-strong bg-surface text-ink shadow-card hover:border-ink/35 hover:bg-subtle/40'
      }`}
    >
      {loading ? (
        <span
          className="h-[18px] w-[18px] animate-spin rounded-full border-2 border-border-strong border-t-primary"
          aria-hidden
        />
      ) : (
        <Icon name="google" size={18} />
      )}
      {loading ? 'Redirecting to Google…' : label}
    </button>
  );
}

export function AuthDivider({ label = 'or use your email' }: { label?: string }) {
  return (
    <div className="my-3.5 flex items-center gap-3 text-[0.75rem] font-medium text-muted">
      <span className="h-px flex-1 bg-gradient-to-r from-transparent to-border/80" />
      {label}
      <span className="h-px flex-1 bg-gradient-to-l from-transparent to-border/80" />
    </div>
  );
}
