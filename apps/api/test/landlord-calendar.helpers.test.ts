import { describe, expect, it } from 'bun:test';

import { CALENDAR_EVENT_TYPES, type CalendarEvent } from '@haven-space/contracts/calendar';
import {
  buildCalendarSummary,
  calendarReferenceDate,
  capCalendarEvents,
  isCalendarWindowValid,
  parseCalendarTypes,
  sortCalendarEvents,
} from '../src/features/calendar/repositories/landlord-calendar';

describe('landlord calendar helpers', () => {
  it('accepts a window of one to 62 days and rejects anything else', () => {
    expect(isCalendarWindowValid('2026-01-01', '2026-02-01')).toBe(true);
    expect(isCalendarWindowValid('2026-01-01', '2026-01-02')).toBe(true);
    expect(isCalendarWindowValid('2026-02-01', '2026-01-01')).toBe(false);
    expect(isCalendarWindowValid('2026-01-01', '2026-01-01')).toBe(false);
    expect(isCalendarWindowValid('2026-01-01', '2026-06-01')).toBe(false);
    expect(isCalendarWindowValid('01-01-2026', '2026-02-01')).toBe(false);
    expect(isCalendarWindowValid(undefined, '2026-02-01')).toBe(false);
  });

  it('derives a charge against the window, not against today', () => {
    // A past window is judged as of its own last day, so browsing history never
    // repaints it with today's overdue tint (agent default §14-9).
    expect(calendarReferenceDate('2026-10-12', '2026-02-01')).toBe('2026-01-31');
    expect(calendarReferenceDate('2026-10-12', '2026-11-01')).toBe('2026-10-12');
  });

  it('expands families and event types, and ignores nothing it does not know', () => {
    expect(parseCalendarTypes(undefined)).toBeNull();
    expect(parseCalendarTypes('money')).toEqual(['charge_due', 'payment_received']);
    expect(parseCalendarTypes('MONEY,tenancy')).toEqual([
      'charge_due',
      'payment_received',
      'tenancy_move_in',
      'tenancy_move_out',
      'leave_requested',
    ]);
    expect(parseCalendarTypes('charge_due,announcement_publish')).toEqual([
      'charge_due',
      'announcement_publish',
    ]);
    expect(parseCalendarTypes('not_a_type')).toEqual([]);
    expect(CALENDAR_EVENT_TYPES.length).toBe(9);
  });

  it('sorts by date, then family order, then id', () => {
    const base = {
      family: 'money' as const,
      status: 'pending',
      approximate: false,
      amount: null,
      late_fee: null,
      charge_type: null,
      description: null,
      period_start: null,
      period_end: null,
      reference_number: null,
      boarder: null,
      room: null,
      property: null,
      subject: 'Boarder 2',
      link: { to: '/landlord/payments', label: 'View ledger' },
    };

    const sorted = sortCalendarEvents([
      { ...base, id: 'b', type: 'announcement_publish', family: 'content', date: '2026-01-02' },
      { ...base, id: 'a', type: 'payment_received', date: '2026-01-02' },
      { ...base, id: 'c', type: 'tenancy_move_in', family: 'tenancy', date: '2026-01-01' },
    ]);

    expect(sorted.map(event => event.id)).toEqual(['c', 'a', 'b']);
  });

  it('caps a window payload and reports the real total', () => {
    const events = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as unknown as CalendarEvent[];
    const capped = capCalendarEvents(events, 2);

    expect(capped.events.map(event => event.id)).toEqual(['a', 'b']);
    expect(capped.total).toBe(3);
    expect(capped.truncated).toBe(true);
    expect(capCalendarEvents(events, 5).truncated).toBe(false);
  });

  it('sums money and overdue from the events themselves', () => {
    const events = [
      { type: 'charge_due', family: 'money', amount: 6500, status: 'overdue' },
      { type: 'charge_due', family: 'money', amount: 7000, status: 'paid' },
      { type: 'payment_received', family: 'money', amount: 7000, status: 'paid' },
      { type: 'tenancy_move_in', family: 'tenancy', amount: null, status: 'confirmed' },
    ] as unknown as CalendarEvent[];

    expect(buildCalendarSummary(events)).toEqual({
      due_amount: 13500,
      collected_amount: 7000,
      overdue_count: 1,
      overdue_amount: 6500,
    });
  });
});
