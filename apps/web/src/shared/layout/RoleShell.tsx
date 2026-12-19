import { useCallback, useState, type ReactNode } from 'react';
import { Sidebar, type NavItem } from './Sidebar';
import { Topbar } from './Topbar';
import { RestrictionBanner } from './RestrictionBanner';

/**
 * Role shell: fixed-viewport sidebar, pinned topbar, and contained scrolling main panel.
 *
 * No `title` prop — the topbar carries breadcrumbs and each page names itself
 * with a `PageHeader` (`landlord-apple-ui-restructure` D7/D10/R8).
 *
 * The outer shell stays pinned to `h-dvh overflow-hidden` so the rounded frame,
 * sidebar, and topbar never scroll away; scrolling happens inside `#main-content`.
 */
export function RoleShell({
  nav = [],
  children,
  onboardingIncomplete,
  onboardingSkipped,
}: {
  nav?: NavItem[];
  children: ReactNode;
  onboardingIncomplete?: boolean;
  onboardingSkipped?: boolean;
}) {
  const [navOpen, setNavOpen] = useState(false);
  const closeNav = useCallback(() => setNavOpen(false), []);
  const hasNav = nav.length > 0;

  return (
    <div className="flex h-dvh overflow-hidden bg-cream">
      <a
        href="#main-content"
        className="sr-only z-[60] rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-cream focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      {hasNav && <Sidebar nav={nav} mobileOpen={navOpen} onMobileClose={closeNav} />}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar onOpenNav={hasNav ? () => setNavOpen(true) : undefined} />
        <main
          id="main-content"
          className="custom-scrollbar mx-2 mb-2 min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-surface px-4 pb-16 pt-5 shadow-card sm:mx-3 sm:mb-3 sm:px-6 lg:ml-0 lg:mr-3 lg:px-8 lg:pt-7"
        >
          <div className="mx-auto max-w-[1280px]">
            <RestrictionBanner
              isIncomplete={onboardingIncomplete}
              isSkipped={onboardingSkipped}
              onCompleteProfile={() => (window.location.href = '/onboarding')}
            />
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
