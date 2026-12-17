import { afterEach, expect, test, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type {
  MaintenanceRequestDetail,
  MaintenanceStatus,
} from '@haven-space/contracts/maintenance';

import { BoarderMaintenancePage } from '../../src/features/maintenance/components/BoarderMaintenancePage';
import { RequestDetailDrawer } from '../../src/features/maintenance/components/RequestDetailDrawer';
import { RequestFormModal } from '../../src/features/maintenance/components/RequestFormModal';
import { validatePhotos, validateRequestForm } from '../../src/features/maintenance/maintenance';

vi.mock('../../src/features/auth/auth-context', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({
    token: 'token-1',
    user: { id: 3, first_name: 'Lara', last_name: 'Landlord', role: 'landlord' },
    isAuthenticated: true,
    isHydrated: true,
  }),
}));

afterEach(() => cleanup());

function detail(allowed: MaintenanceStatus[]): MaintenanceRequestDetail {
  return {
    id: 7,
    reference: 'MR-0007',
    title: 'Leaking faucet',
    category: 'plumbing',
    category_other: null,
    location: 'my_room',
    location_detail: null,
    priority: 'high',
    status: 'submitted',
    boarder_id: 1,
    boarder_name: 'Bea Boarder',
    property_id: 1,
    property_name: 'Sunrise House',
    room_id: 2,
    room_label: 'Room 2',
    comment_count: 0,
    created_at: '2026-10-08 10:00:00',
    updated_at: '2026-10-08 10:00:00',
    resolved_at: null,
    description: 'Drips all night',
    resolution_note: null,
    rejection_reason: null,
    photos: [],
    comments: [],
    history: [],
    allowed_actions: allowed,
  };
}

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

function stubFetch(payload: unknown) {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(payload), { status: 200 })) as unknown as typeof fetch;
}

test('boarder empty state shows the title, text and a New Request button', async () => {
  stubFetch({ data: [] });
  wrap(<BoarderMaintenancePage />);

  expect(await screen.findByText('No Maintenance Requests Yet')).toBeDefined();
  expect(screen.getByText(/You haven't submitted any maintenance requests yet/)).toBeDefined();
  expect(screen.getByRole('button', { name: 'New Request' })).toBeDefined();
});

test('the form blocks an empty submit and shows the urgent warning', () => {
  wrap(<RequestFormModal open onClose={() => {}} onCreated={() => {}} />);

  fireEvent.click(screen.getByRole('button', { name: 'Submit Request' }));
  expect(screen.getByText('Enter a short title.')).toBeDefined();
  expect(screen.getByText('Describe the issue.')).toBeDefined();

  expect(screen.queryByText(/does not replace calling emergency services/)).toBeNull();
  fireEvent.change(screen.getByLabelText('Priority'), { target: { value: 'urgent' } });
  expect(screen.getByText(/does not replace calling emergency services/)).toBeDefined();
});

test('validators', () => {
  expect(
    validateRequestForm({
      title: 'x',
      category: 'other',
      categoryOther: '',
      location: 'kitchen',
      locationDetail: '',
      description: 'd',
    })
  ).toEqual({
    categoryOther: 'Describe the category.',
    locationDetail: 'Add a few details about the location.',
  });
  expect(validatePhotos(5, [new File([''], 'a.png', { type: 'image/png' })])).toMatch(/up to 5/);
  expect(validatePhotos(0, [new File([''], 'a.gif', { type: 'image/gif' })])).toMatch(/JPG/);
});

test('landlord sees only the actions the API allows; reject needs a reason', async () => {
  stubFetch({ data: detail(['acknowledged', 'rejected']) });
  wrap(
    <RequestDetailDrawer role="landlord" requestId={7} onClose={() => {}} onNotify={() => {}} />
  );

  expect(await screen.findByRole('button', { name: 'Acknowledge' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Mark resolved' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Cancel request' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Reject request' }).at(-1)!);
  expect(await screen.findByText('A reason is required to reject a request.')).toBeDefined();
});

test('boarder cancel button only when cancelled is allowed', async () => {
  stubFetch({ data: detail(['cancelled']) });
  wrap(<RequestDetailDrawer role="boarder" requestId={7} onClose={() => {}} onNotify={() => {}} />);

  expect(await screen.findByRole('button', { name: 'Cancel request' })).toBeDefined();
});
