import { it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ComponentType } from 'react';
import { Route } from '../../src/routes/haven-ai';
import { Sidebar } from '../../src/shared/layout/Sidebar';
import { NotificationBell } from '../../src/features/notifications/components/NotificationBell';
import { MapModal } from '../../src/features/rooms/components/MapModal';
import { getCurrentCoordinates } from '../../src/features/rooms/geolocation';
import { chatStream } from '../../src/features/ai/ai.api';
import { BOARDER_NAV, LANDLORD_NAV, ADMIN_NAV } from '../../src/shared/navigation/nav';

const session = vi.hoisted(() => ({
  isAuthenticated: true,
  isHydrated: true,
  token: 'session',
  user: { role: 'boarder' },
}));
vi.mock('../../src/features/auth/auth-context', () => ({ useAuth: () => session }));
vi.mock('../../src/features/ai/ai.api', () => ({
  chatStream: vi.fn(async () => ({ success: true, response: 'Answer' })),
}));
vi.mock('../../src/shared/layout/PublicNavbar', () => ({ PublicNavbar: () => null }));
vi.mock('../../src/features/messages/use-unread-messages', () => ({ useUnreadMessages: () => 0 }));
vi.mock('../../src/features/notifications/notifications.api', () => ({
  getNotifications: async () => ({ data: { notifications: [] } }),
  getUnreadCount: async () => ({ data: { unread_count: 0 } }),
}));
vi.mock('../../src/features/rooms/geolocation', () => ({
  supportsGeolocation: () => true,
  hasLocationOptIn: () => false,
  getCurrentCoordinates: vi.fn(async () => ({ latitude: 14.6, longitude: 121 })),
}));
vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useLocation: () => ({ pathname: '/boarder' }),
  Link: ({
    children,
    to,
    title,
    'aria-label': ariaLabel,
    onMouseEnter,
    onMouseLeave,
    onFocus,
    onBlur,
  }: {
    children: React.ReactNode;
    to: string;
    title?: string;
    'aria-label'?: string;
    onMouseEnter?: React.MouseEventHandler<HTMLAnchorElement>;
    onMouseLeave?: React.MouseEventHandler<HTMLAnchorElement>;
    onFocus?: React.FocusEventHandler<HTMLAnchorElement>;
    onBlur?: React.FocusEventHandler<HTMLAnchorElement>;
  }) => (
    <a
      href={to}
      title={title}
      aria-label={ariaLabel}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {children}
    </a>
  ),
}));
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();
});

it('unlocks restored blocked chats as soon as a signed-in session hydrates', async () => {
  sessionStorage.setItem(
    'haven_ai_pending',
    JSON.stringify({ history: [], blocked: true, pendingMessage: null })
  );
  const Chat = Route.options.component as ComponentType;
  session.isAuthenticated = false;
  const view = render(<Chat />);
  const input = screen.getByLabelText('Message Haven AI') as HTMLTextAreaElement;
  expect(input.disabled).toBe(true);
  session.isAuthenticated = true;
  view.rerender(<Chat />);
  expect(input.disabled).toBe(false);
  expect(screen.queryByText('Sign up')).toBeNull();
  expect(sessionStorage.getItem('haven_ai_pending')).toBeNull();
  fireEvent.change(input, { target: { value: 'Quezon' } });
  fireEvent.submit(input.form!);
  await screen.findByText('Answer');
  expect(chatStream).toHaveBeenCalledWith('Quezon', [], expect.any(Function), 'session');
});
it('opens the hero map before requesting coordinates and uses the returned position', async () => {
  const view = render(<MapModal open={false} onClose={() => {}} locateOnOpen />);
  expect(getCurrentCoordinates).not.toHaveBeenCalled();
  view.rerender(<MapModal open onClose={() => {}} locateOnOpen />);
  await screen.findByText('Showing boarding houses around your location.');
  expect(getCurrentCoordinates).toHaveBeenCalledTimes(1);
});
it('keeps the mobile notification panel inset from both edges and closes on Escape', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NotificationBell />
    </QueryClientProvider>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
  expect(screen.getByRole('dialog').className).toContain('inset-x-4');
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
for (const nav of [BOARDER_NAV, LANDLORD_NAV, ADMIN_NAV]) {
  it('defaults collapsed and persists expanded state across page changes for ' + nav[0]!.to, () => {
    localStorage.removeItem('haven.sidebar');
    const view = render(<Sidebar nav={nav} />);
    const firstItem = screen.getByLabelText(nav[0]!.label);
    fireEvent.mouseEnter(firstItem);
    expect(screen.getByRole('tooltip').textContent).toBe(nav[0]!.label);
    fireEvent.click(screen.getByLabelText('Open sidebar'));
    expect(screen.getByText(nav[0]!.label)).toBeTruthy();
    view.unmount();
    render(<Sidebar nav={nav} />);
    fireEvent.click(screen.getByLabelText('Collapse sidebar'));
    expect(screen.getByLabelText('Open sidebar')).toBeTruthy();
    localStorage.removeItem('haven.sidebar');
  });
}
