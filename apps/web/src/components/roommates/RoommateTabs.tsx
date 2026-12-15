import { Link } from '@tanstack/react-router';

const TABS = [
  { to: '/boarder/roommates', label: 'Find Roommates', exact: true },
  { to: '/boarder/roommates/requests', label: 'Requests', exact: false },
  { to: '/boarder/roommates/connections', label: 'My Roommates', exact: false },
  { to: '/boarder/roommates/profile', label: 'My Profile', exact: false },
] as const;

/** Sub-navigation shared by every Roommate Finder page. Scrolls sideways on phones. */
export function RoommateTabs() {
  return (
    <nav aria-label="Roommate Finder" className="-mx-1 mb-6 overflow-x-auto">
      <ul className="flex min-w-max gap-1 border-b border-border px-1">
        {TABS.map(tab => (
          <li key={tab.to}>
            <Link
              to={tab.to}
              activeOptions={{ exact: tab.exact }}
              className="-mb-px inline-block border-b-2 px-3 py-2.5 text-sm font-medium transition-colors"
              activeProps={{ className: 'border-primary text-primary' }}
              inactiveProps={{ className: 'border-transparent text-muted hover:text-ink' }}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
