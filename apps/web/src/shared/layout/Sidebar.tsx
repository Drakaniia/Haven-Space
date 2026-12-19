import { Link, useLocation } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../features/auth/auth-context';
import { messagesPath } from '../../features/messages/messages';
import type { NavItem } from '../navigation/nav';
import { useUnreadMessages } from '../../features/messages/use-unread-messages';
import { Icon } from '../ui/Icon';

/** Stable, order-independent key fragment for a nav item's search params. */
function searchKey(search: Record<string, string>): string {
  return Object.keys(search)
    .sort()
    .map(key => `${key}=${search[key]}`)
    .join('&');
}

const ROLE_LABEL: Record<string, string> = {
  boarder: 'Boarder',
  landlord: 'Landlord',
  admin: 'Admin console',
};

function useNavGroups(nav: NavItem[]) {
  return useMemo(() => {
    const map = new Map<string, NavItem[]>();
    for (const item of nav) {
      const key = item.group ?? 'Main';
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.entries()];
  }, [nav]);
}

function isSettingsItem(item: NavItem): boolean {
  return item.icon === 'settings' || item.search?.tab === 'settings';
}

interface RailTooltip {
  label: string;
  top: number;
  left: number;
}

function PanelLeftIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M9 4v16" />
    </svg>
  );
}

function NavLinkItem({
  item,
  collapsed,
  unreadCount,
  onNavigate,
  onShowTooltip,
  onHideTooltip,
}: {
  item: NavItem;
  collapsed: boolean;
  unreadCount: number;
  onNavigate?: () => void;
  onShowTooltip?: (label: string, el: HTMLElement) => void;
  onHideTooltip?: () => void;
}) {
  return (
    <Link
      to={item.to}
      // Root dashboards (`/boarder`, `/landlord`) must match exactly so they
      // don't stay highlighted on every subpage; `/admin` uses `search` instead.
      activeOptions={{ exact: item.to === '/boarder' || item.to === '/landlord' }}
      // `Link` matches on search by default, so passing `search` keeps exactly
      // one admin section active at a time.
      search={item.search}
      onClick={onNavigate}
      onMouseEnter={collapsed ? event => onShowTooltip?.(item.label, event.currentTarget) : undefined}
      onMouseLeave={collapsed ? onHideTooltip : undefined}
      onFocus={collapsed ? event => onShowTooltip?.(item.label, event.currentTarget) : undefined}
      onBlur={collapsed ? onHideTooltip : undefined}
      aria-label={collapsed ? item.label : undefined}
      // Constant `pl-[9px]` keeps the 18px icon centered at 28px in the 56px rail
      // so icons never jump horizontally while the width animates.
      className="group relative flex h-9 w-full items-center gap-2.5 overflow-hidden whitespace-nowrap rounded-lg pl-[9px] pr-2.5 text-sm text-gray-ink transition-[background-color,color,transform] duration-150 ease-out hover:bg-subtle hover:text-ink active:scale-[0.98] motion-reduce:transition-none"
      activeProps={{
        className: 'bg-mint !text-primary-dark font-semibold hover:bg-mint',
      }}
    >
      <Icon name={item.icon} size={18} className="shrink-0" />
      <span
        aria-hidden={collapsed}
        className={`truncate transition-opacity duration-150 ease-out motion-reduce:transition-none ${
          collapsed ? 'pointer-events-none opacity-0' : 'opacity-100'
        }`}
      >
        {item.label}
      </span>
      {unreadCount > 0 ? (
        <>
          <span
            aria-label={
              collapsed
                ? `${unreadCount} unread ${unreadCount === 1 ? 'message' : 'messages'}`
                : undefined
            }
            aria-hidden={!collapsed}
            className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-clay ring-2 ring-surface transition-opacity duration-150 motion-reduce:transition-none ${
              collapsed ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          />
          <span
            aria-label={
              !collapsed
                ? `${unreadCount} unread ${unreadCount === 1 ? 'message' : 'messages'}`
                : undefined
            }
            aria-hidden={collapsed}
            className={`ml-auto min-w-5 shrink-0 rounded-full bg-clay px-1.5 text-center text-[11px] font-bold leading-5 text-white transition-opacity duration-150 motion-reduce:transition-none ${
              collapsed ? 'pointer-events-none opacity-0' : 'opacity-100'
            }`}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        </>
      ) : null}
    </Link>
  );
}

/**
 * The nav list itself, shared by the pinned desktop rail and the mobile drawer
 * so both always agree about what exists and what is active.
 */
function NavList({
  nav,
  collapsed,
  onNavigate,
  onShowTooltip,
  onHideTooltip,
}: {
  nav: NavItem[];
  collapsed: boolean;
  onNavigate?: () => void;
  onShowTooltip?: (label: string, el: HTMLElement) => void;
  onHideTooltip?: () => void;
}) {
  const { user } = useAuth();
  // The unread total rides on the Messages item itself rather than on a
  // `NavItem` field: the nav lists are shared constants, and one shared query
  // keeps the badge and the inbox in sync (spec `messages-feature-review` R9).
  const messagesItemPath = messagesPath(user?.role);
  const unread = useUnreadMessages(user?.role === 'boarder' || user?.role === 'landlord');
  const groups = useNavGroups(nav);

  return (
    <>
      {groups.map(([group, items], index) => (
        <div key={group} className={index === 0 ? 'px-2.5' : 'mt-2 px-2.5'}>
          {/* Constant h-6 slot keeps icons pinned vertically while label and divider crossfade. */}
          {groups.length > 1 ? (
            <div className="relative flex h-6 items-center overflow-hidden">
              <p
                aria-hidden={collapsed}
                className={`truncate px-2.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-muted transition-opacity duration-150 ease-out motion-reduce:transition-none ${
                  collapsed ? 'pointer-events-none opacity-0' : 'opacity-100'
                }`}
              >
                {group}
              </p>
              {index > 0 ? (
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute left-1.5 right-auto top-1/2 h-px w-6 -translate-y-1/2 bg-border transition-opacity duration-150 ease-out motion-reduce:transition-none ${
                    collapsed ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              ) : null}
            </div>
          ) : null}
          <div className="space-y-0.5">
            {items.map(item => (
              <NavLinkItem
                // `to` alone is not unique root-wide: admin's sections all sit on
                // `/admin` and differ only by search (`admin-apple-ui-restructure` R7).
                key={`${item.to}${item.search ? `?${searchKey(item.search)}` : ''}`}
                item={item}
                collapsed={collapsed}
                unreadCount={item.to === messagesItemPath ? unread : 0}
                onNavigate={onNavigate}
                onShowTooltip={onShowTooltip}
                onHideTooltip={onHideTooltip}
              />
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function Brand({ collapsed, role }: { collapsed: boolean; role?: string }) {
  return (
    <Link to="/" className="flex min-w-0 items-center gap-2.5" aria-label="Haven Space home">
      <img
        src="/assets/images/Haven_Space_Logo.png"
        alt=""
        className="h-8 w-8 shrink-0 object-contain"
      />
      {!collapsed ? (
        <span className="min-w-0 leading-tight">
          <span className="block font-display text-[1.0625rem] font-semibold tracking-[-0.01em] text-ink">
            Haven Space
          </span>
          {role ? (
            <span className="block truncate text-xs font-medium text-muted">
              {ROLE_LABEL[role] ?? role}
            </span>
          ) : null}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * Role navigation.
 *
 * Desktop (`lg`+): a pinned, collapsible rail — `.chrome-sidebar` is a heavier
 * material than the topbar's because it is structural, not floating.
 *
 * Below `lg` the rail is hidden and the same list lives in a slide-over drawer
 * opened from the topbar's menu button. The drawer is a plain `div` (never a
 * second `aside`) so the shell keeps exactly one sidebar landmark.
 */
export function Sidebar({
  nav,
  mobileOpen = false,
  onMobileClose,
}: {
  nav: NavItem[];
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}) {
  const [collapsed, setCollapsed] = useState(true);
  const [tooltip, setTooltip] = useState<RailTooltip | null>(null);
  const { user } = useAuth();
  const { pathname } = useLocation();
  const { primaryNav, pinnedNav } = useMemo(() => {
    const primary: NavItem[] = [];
    const pinned: NavItem[] = [];
    for (const item of nav) {
      (isSettingsItem(item) ? pinned : primary).push(item);
    }
    return { primaryNav: primary, pinnedNav: pinned };
  }, [nav]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('haven.sidebar');
      if (saved === 'expanded') setCollapsed(false);
      else if (saved === 'collapsed') setCollapsed(true);
    } catch {
      /* Keep collapsed. */
    }
  }, []);
  const drawerRef = useRef<HTMLDivElement>(null);

  function showTooltip(label: string, el: HTMLElement) {
    if (!collapsed) return;
    const rect = el.getBoundingClientRect();
    setTooltip({
      label,
      top: rect.top + rect.height / 2,
      left: rect.right + 10,
    });
  }

  function hideTooltip() {
    setTooltip(null);
  }

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    setTooltip(null);
    try {
      localStorage.setItem('haven.sidebar', next ? 'collapsed' : 'expanded');
    } catch {
      /* Storage is optional. */
    }
  }

  // Close the drawer whenever the route changes underneath it.
  useEffect(() => {
    onMobileClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerRef.current
      ?.querySelector<HTMLElement>('a[href], button')
      ?.focus({ preventScroll: true });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onMobileClose?.();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen, onMobileClose]);

  return (
    <>
      {/* Pinned at `lg` so the rail can't be scrolled away: `lg:h-screen` gives the `nav`
          a bounded height to scroll in. The page stays the scroll container (no ancestor
          may set `overflow`). */}
      <aside
        className={`chrome-sidebar hidden h-full shrink-0 flex-col transition-[width] duration-[240ms] ease-[var(--ease-settle)] motion-reduce:transition-none lg:flex ${
          collapsed ? 'w-14' : 'w-60'
        }`}
      >
        {/* Single unified header keeps the logo pinned at the exact same x/y position
            across collapse and expand instead of swapping DOM branches. */}
        <div className="flex h-14 shrink-0 items-center overflow-hidden px-2.5">
          {collapsed ? (
            <button
              type="button"
              aria-label="Open sidebar"
              aria-expanded={false}
              onClick={toggleCollapsed}
              onMouseEnter={event => showTooltip('Open sidebar', event.currentTarget)}
              onMouseLeave={hideTooltip}
              onFocus={event => showTooltip('Open sidebar', event.currentTarget)}
              onBlur={hideTooltip}
              className="group relative grid size-9 shrink-0 place-items-center rounded-lg text-ink transition-colors hover:bg-subtle focus-visible:bg-subtle"
            >
              <img
                src="/assets/images/Haven_Space_Logo.png"
                alt=""
                className="h-7 w-7 object-contain transition-[opacity,transform] duration-150 ease-out group-hover:scale-95 group-hover:opacity-0 group-focus-visible:scale-95 group-focus-visible:opacity-0 motion-reduce:transition-none"
              />
              <span className="pointer-events-none absolute inset-0 grid scale-95 place-items-center opacity-0 transition-[opacity,transform] duration-150 ease-out group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100 motion-reduce:transition-none">
                <PanelLeftIcon size={18} />
              </span>
            </button>
          ) : (
            <Link
              to="/"
              aria-label="Haven Space home"
              className="grid size-9 shrink-0 place-items-center rounded-lg transition-colors hover:bg-subtle"
            >
              <img
                src="/assets/images/Haven_Space_Logo.png"
                alt=""
                className="h-7 w-7 object-contain"
              />
            </Link>
          )}
          <div
            aria-hidden={collapsed}
            className={`ml-2 min-w-0 flex-1 overflow-hidden whitespace-nowrap leading-tight transition-opacity duration-150 ease-out motion-reduce:transition-none ${
              collapsed ? 'pointer-events-none opacity-0' : 'opacity-100'
            }`}
          >
            <span className="block truncate font-display text-[1.0625rem] font-semibold tracking-[-0.01em] text-ink">
              Haven Space
            </span>
            {user?.role ? (
              <span className="block truncate text-xs font-medium text-muted">
                {ROLE_LABEL[user.role] ?? user.role}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Collapse sidebar"
            aria-expanded={!collapsed}
            aria-hidden={collapsed}
            tabIndex={collapsed ? -1 : 0}
            onClick={toggleCollapsed}
            className={`ml-1 grid size-9 shrink-0 place-items-center rounded-lg text-gray-ink transition-[opacity,background-color,color] duration-150 ease-out hover:bg-subtle hover:text-ink motion-reduce:transition-none ${
              collapsed ? 'pointer-events-none opacity-0' : 'opacity-100'
            }`}
          >
            <PanelLeftIcon size={18} />
          </button>
        </div>
        <nav
          aria-label="Primary"
          className="custom-scrollbar flex-1 overflow-y-auto overflow-x-hidden py-2"
          onScroll={hideTooltip}
        >
          <NavList
            nav={primaryNav}
            collapsed={collapsed}
            onShowTooltip={showTooltip}
            onHideTooltip={hideTooltip}
          />
        </nav>
        {pinnedNav.length > 0 ? (
          <div className="shrink-0 overflow-x-hidden border-t border-border/70 px-2.5 py-2">
            <div className="space-y-0.5">
              {pinnedNav.map(item => (
                <NavLinkItem
                  key={`${item.to}${item.search ? `?${searchKey(item.search)}` : ''}`}
                  item={item}
                  collapsed={collapsed}
                  unreadCount={0}
                  onShowTooltip={showTooltip}
                  onHideTooltip={hideTooltip}
                />
              ))}
            </div>
          </div>
        ) : null}
        {collapsed && tooltip ? (
          <div
            role="tooltip"
            style={{ top: tooltip.top, left: tooltip.left }}
            className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1.5 text-xs font-medium text-surface shadow-lift"
          >
            {tooltip.label}
          </div>
        ) : null}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            aria-hidden="true"
            className="modal-fade absolute inset-0 bg-ink/35 backdrop-blur-[2px]"
            onClick={onMobileClose}
          />
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="drawer-in absolute inset-y-0 left-0 flex w-[min(19rem,86vw)] flex-col rounded-r-2xl border-r border-border bg-surface shadow-pop"
          >
            <div className="flex h-14 items-center justify-between border-b border-border/70 px-4">
              <Brand collapsed={false} role={user?.role} />
              <button
                type="button"
                aria-label="Close navigation"
                onClick={onMobileClose}
                className="-mr-1 rounded-lg p-1.5 text-gray-ink hover:bg-subtle hover:text-ink"
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <nav aria-label="Primary" className="custom-scrollbar flex-1 overflow-y-auto py-3">
              <NavList nav={primaryNav} collapsed={false} onNavigate={onMobileClose} />
            </nav>
            {pinnedNav.length > 0 ? (
              <div className="shrink-0 border-t border-border/70 px-2.5 py-2">
                <div className="space-y-0.5">
                  {pinnedNav.map(item => (
                    <NavLinkItem
                      key={`${item.to}${item.search ? `?${searchKey(item.search)}` : ''}`}
                      item={item}
                      collapsed={false}
                      unreadCount={0}
                      onNavigate={onMobileClose}
                    />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

export type { NavItem };
