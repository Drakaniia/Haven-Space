import type {
  CalendarCounts,
  CalendarEvent,
  CalendarEventType,
  CalendarFamily,
  CalendarLink,
  CalendarSummary,
} from '@haven-space/contracts/calendar';

/** Which family each event type belongs to. Drives the sort order and the filters. */
export const CALENDAR_EVENT_FAMILY: Record<CalendarEventType, CalendarFamily> = {
  charge_due: 'money',
  payment_received: 'money',
  application_received: 'applications',
  application_accepted: 'applications',
  application_confirmed: 'applications',
  tenancy_move_in: 'tenancy',
  tenancy_move_out: 'tenancy',
  leave_requested: 'tenancy',
  announcement_publish: 'content',
};

/**
 * Fixed family order, so a day's chips never reshuffle between refetches
 * (spec §5.2). Money is the most actionable, so it leads.
 */
export const CALENDAR_FAMILY_ORDER: readonly CalendarFamily[] = [
  'money',
  'tenancy',
  'applications',
  'content',
];

/**
 * One window's payload cap (spec D23). The response reports `truncated` and the
 * real `total` so the page can say "showing 500 of N" instead of silently
 * dropping a busy month's work.
 */
export const MAX_CALENDAR_EVENTS = 500;

/** Two adjacent months, which is every window the page ever asks for (D16). */
export const MAX_CALENDAR_WINDOW_DAYS = 62;

export interface CalendarWindow {
  from: string;
  to: string;
}

export interface CalendarResult {
  window: CalendarWindow;
  /** Manila "today" from the server, so the client never guesses (D20). */
  today: string;
  property_id: number | null;
  counts: CalendarCounts;
  total: number;
  truncated: boolean;
  summary: CalendarSummary;
  events: CalendarEvent[];
}

export interface CalendarQuery {
  from: string;
  to: string;
  propertyId?: number | null;
  types?: CalendarEventType[] | null;
}

export const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export const LINKS: Record<CalendarEventType, CalendarLink> = {
  charge_due: { to: '/landlord/payments', label: 'View ledger' },
  payment_received: { to: '/landlord/payments', label: 'View ledger' },
  application_received: { to: '/landlord/applications', label: 'View application' },
  application_accepted: { to: '/landlord/applications', label: 'View application' },
  application_confirmed: { to: '/landlord/applications', label: 'View application' },
  tenancy_move_in: { to: '/landlord/boarders', label: 'View boarder' },
  tenancy_move_out: { to: '/landlord/boarders', label: 'View boarder' },
  leave_requested: { to: '/landlord/boarders', label: 'View boarder' },
  announcement_publish: { to: '/landlord/announcements', label: 'View announcement' },
};
