import { afterEach, describe, expect, mock, test } from 'bun:test';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';

import { PaymentMonitorTable } from '../../src/features/payments/components/PaymentMonitorTable';
import type { TrackerRow } from '@haven-space/contracts/payments';
import { row } from './payments-monitor-fixtures';

/**
 * The monitoring table and its status vocabulary (spec
 * `landlord-payments-monitoring` §3, §7, §19).
 *
 * The seven labels are the page's contract, so every server state is pinned here,
 * along with the precedence rules that decide which label wins.
 */

mock.module('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ to, children }: { to: unknown; children: ReactNode }) => (
    <a href={String(to)}>{children}</a>
  ),
  Outlet: () => null,
  useNavigate: () => () => {},
  useLocation: () => ({
    href: '/landlord/payments',
    searchStr: '',
    pathname: '/landlord/payments',
  }),
}));

afterEach(() => cleanup());

function renderTable(
  rows: TrackerRow[],
  overrides: Partial<Parameters<typeof PaymentMonitorTable>[0]> = {}
) {
  const calls = { tenant: 0, review: 0, remind: 0, retry: 0, clear: 0 };

  render(
    <PaymentMonitorTable
      rows={rows}
      monthName="October 2026"
      loading={false}
      activeApplicationId={null}
      hasProperties
      hasFilters={false}
      error={null}
      onRetry={() => (calls.retry += 1)}
      onClearFilters={() => (calls.clear += 1)}
      onOpenTenant={() => (calls.tenant += 1)}
      onReview={() => (calls.review += 1)}
      onRemind={() => (calls.remind += 1)}
      {...overrides}
    />
  );

  return calls;
}

describe('table rendering', () => {
  test('renders the six brief columns and one action per state', () => {
    renderTable([
      row({ application_id: 1, status: 'paid' }),
      row({ application_id: 2, boarder_name: 'John Dela Cruz', status: 'overdue' }),
      row({
        application_id: 3,
        boarder_name: 'Liam Garcia',
        has_pending_claim: true,
        pending_claim_charge_id: 93,
      }),
      row({
        application_id: 4,
        boarder_name: 'Nina Cruz',
        status: 'no_charge',
        current_charge_id: null,
      }),
    ]);

    const table = within(screen.getByRole('table', { name: 'Payments for October 2026' }));

    expect(table.getAllByRole('columnheader').map(cell => cell.textContent?.trim())).toEqual([
      'Tenant',
      'Room',
      'Due date',
      'Amount',
      'Status',
      'Action',
    ]);
    expect(table.getByRole('button', { name: "View Maria Santos's payments" })).toBeDefined();
    expect(table.getByRole('button', { name: 'Remind John Dela Cruz' })).toBeDefined();
    expect(table.getByRole('button', { name: "Review Liam Garcia's proof" })).toBeDefined();
    // A tenant with nothing billed this month is listed, but has no action at all.
    const ninaRow = table
      .getByRole('button', { name: 'Open payment details for Nina Cruz' })
      .closest('tr') as HTMLTableRowElement;

    expect(ninaRow.lastElementChild?.textContent?.trim()).toBe('—');
    expect(table.getByText('No charge yet')).toBeDefined();
  });

  test('raises the row actions through the callbacks', () => {
    const calls = renderTable([
      row({ application_id: 1, status: 'overdue' }),
      row({ application_id: 2, boarder_name: 'Liam Garcia', has_pending_claim: true }),
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Remind Maria Santos' }));
    fireEvent.click(screen.getByRole('button', { name: "Review Liam Garcia's proof" }));
    fireEvent.click(screen.getByRole('button', { name: 'Open payment details for Maria Santos' }));

    expect(calls.remind).toBe(1);
    expect(calls.review).toBe(1);
    expect(calls.tenant).toBe(1);
  });

  test('states the count and the attention count in the footer', () => {
    renderTable([
      row({ application_id: 1, status: 'paid' }),
      row({ application_id: 2, boarder_name: 'John Dela Cruz', status: 'overdue' }),
      row({ application_id: 3, boarder_name: 'Ana Reyes', status: 'in_grace' }),
      row({ application_id: 4, boarder_name: 'Liam Garcia', has_pending_claim: true }),
    ]);

    expect(screen.getByText(/Showing 4 tenants · 3 need attention/)).toBeDefined();
  });

  test('shows skeleton rows while loading, without leaking a false empty state', () => {
    renderTable([], { loading: true });

    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByText(/No tenants to bill/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'October payments' })).toBeDefined();
  });

  test('distinguishes the empty causes', () => {
    renderTable([], { hasProperties: false });

    expect(screen.getByText('No properties yet')).toBeDefined();

    cleanup();

    const calls = renderTable([], { hasFilters: true });

    expect(screen.getByText('Nothing matches these filters')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(calls.clear).toBe(1);
  });

  test('renders the request error with a retry', () => {
    const calls = renderTable([], { error: 'Internal server error' });

    expect(screen.getByText('Internal server error')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(calls.retry).toBe(1);
  });
});
