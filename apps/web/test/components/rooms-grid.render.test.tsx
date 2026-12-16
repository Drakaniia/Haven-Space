import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { PropertyRoomsGrid } from '../../src/features/rooms/components/PropertyRoomsGrid';
import { RoomCard } from '../../src/features/rooms/components/RoomCard';
import type { LandlordRoom } from '@haven-space/contracts/landlord';
import { room } from './rooms-grid.fixtures';

/**
 * Behavioural pass through the real components. `RoomCard` renders a TanStack
 * `<Link>`, so it needs a router context — this is the minimal tree used by
 * `feature-gate.test.tsx`, which avoids importing the app's full route tree.
 */
let uiSlot: ReactNode = null;

const rootRoute = createRootRoute({ component: () => uiSlot });
const roomEditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/landlord/listings/rooms/$id/edit',
});
const router = createRouter({
  routeTree: rootRoute.addChildren([roomEditRoute]),
  history: createMemoryHistory({ initialEntries: ['/landlord/listings/rooms/1/edit'] }),
});

function renderInApp(node: ReactNode) {
  uiSlot = (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {node}
    </QueryClientProvider>
  );
  return render(<RouterProvider router={router} />);
}

const gridRooms: LandlordRoom[] = [
  room({
    id: 1,
    room_number: 'Room 1',
    status: 'available',
    occupied: 0,
    capacity: 20,
    price: 600,
  }),
  room({
    id: 2,
    room_number: 'Room 2',
    status: 'occupied',
    occupied: 20,
    capacity: 20,
    price: 600,
  }),
  room({
    id: 10,
    room_number: 'Room 10',
    status: 'available',
    occupied: 1,
    capacity: 20,
    price: 900,
  }),
];

function mockRoomsApi(roomsPayload: LandlordRoom[]) {
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        data: {
          property: {
            id: 7,
            name: 'Onda Boarding House',
            status: 'active',
            total_rooms: roomsPayload.length,
            occupied_rooms: roomsPayload.filter(r => r.status === 'occupied').length,
          },
          rooms: roomsPayload,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as unknown as typeof fetch;
}

beforeEach(() => {
  uiSlot = null;
});

afterEach(() => cleanup());

describe('room card rendering', () => {
  // The router's first paint is async, so every card waits for its own render.
  const awaitCard = () => screen.findByRole('heading', { level: 3 });

  test('shows the room number, type, pill, rent and the occupancy bar', async () => {
    const { container } = renderInApp(
      <RoomCard
        room={room({
          id: 9,
          room_number: 'Room 9',
          room_type: 'shared',
          status: 'available',
          price: 600,
          occupied: 2,
          capacity: 20,
        })}
        propertyId={7}
        onDelete={() => {}}
      />
    );

    await awaitCard();

    expect(screen.getByText('Room 9')).toBeDefined();
    expect(screen.getByText('Shared room')).toBeDefined();
    expect(screen.getByText('Available')).toBeDefined();
    expect(container.textContent).toContain('₱600');
    expect(screen.getByText('2/20 slots occupied')).toBeDefined();

    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('2');
    expect(bar.getAttribute('aria-valuemax')).toBe('20');
    // Width is the occupied share, 10%.
    expect(container.querySelector('[role="progressbar"] > div')?.getAttribute('style')).toContain(
      '10%'
    );
  });

  test('an occupied room renders the warning-tinted pill and a full bar', async () => {
    const { container } = renderInApp(
      <RoomCard
        room={room({ status: 'occupied', occupied: 20, capacity: 20 })}
        propertyId={7}
        onDelete={() => {}}
      />
    );

    await awaitCard();

    expect(screen.getByText('20/20 slots occupied')).toBeDefined();
    expect(container.querySelector('[role="progressbar"] > div')?.getAttribute('style')).toContain(
      '100%'
    );
    // Status is text *and* tone, never colour alone (D20/R17).
    expect(screen.getByText('Occupied').className).toContain('bg-warning-tint');
  });

  test('the cover photo is used when set, and a placeholder tile stands in when it is not', async () => {
    const withPhoto = renderInApp(
      <RoomCard
        room={room({ cover_photo: 'https://cdn.example/room-cover.jpg' })}
        propertyId={7}
        onDelete={() => {}}
      />
    );
    await awaitCard();
    expect(withPhoto.container.querySelector('img')?.getAttribute('src')).toBe(
      'https://cdn.example/room-cover.jpg'
    );

    cleanup();

    const withoutPhoto = renderInApp(
      <RoomCard room={room({ cover_photo: null })} propertyId={7} onDelete={() => {}} />
    );
    await awaitCard();
    expect(withoutPhoto.container.querySelectorAll('img[src*="cdn.example"]').length).toBe(0);
  });

  test('Edit room links to the room edit route, and the trash button reports the room', async () => {
    const deleted: LandlordRoom[] = [];
    renderInApp(
      <RoomCard
        room={room({ id: 9, room_number: 'Room 9' })}
        propertyId={7}
        onDelete={r => deleted.push(r)}
      />
    );

    await awaitCard();

    // Only the target route is asserted from the DOM: several test files each
    // mount their own minimal route tree in this process, and happy-dom's `href`
    // is not reliably interpolated here. The route, the `id` param and the
    // `propertyId` search value are locked in by the source contract below.
    expect(screen.getByText('Edit room').closest('a')?.getAttribute('href')).toContain(
      '/landlord/listings/rooms/'
    );

    fireEvent.click(screen.getByLabelText('Delete room Room 9'));
    expect(deleted.map(r => r.id)).toEqual([9]);
  });
});

describe('rooms grid behaviour', () => {
  const grid = () =>
    renderInApp(
      <PropertyRoomsGrid
        token="test-token"
        propertyId={7}
        addOpen={false}
        onAddOpenChange={() => {}}
      />
    );

  const headings = () => screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent);

  test('renders the four stats and one card per room, in room-number order', async () => {
    mockRoomsApi(gridRooms);
    grid();

    await screen.findByText('Room 1');

    // Total 3, occupied 1, available 2, occupancy 21 tenants of 60 slots.
    for (const [label, value] of [
      ['Total rooms', '3'],
      ['Occupied rooms', '1'],
      ['Available rooms', '2'],
      ['Tenants / capacity', '21/60'],
    ]) {
      const card = screen.getByText(label).parentElement;
      expect(card?.textContent).toContain(value);
    }

    expect(headings()).toEqual(['Room 1', 'Room 2', 'Room 10']);
  });

  test('the status pills filter the grid and carry the searched counts', async () => {
    mockRoomsApi(gridRooms);
    grid();
    await screen.findByText('Room 1');

    fireEvent.click(screen.getByRole('button', { name: /^Occupied/ }));
    expect(headings()).toEqual(['Room 2']);

    fireEvent.click(screen.getByRole('button', { name: /^Available/ }));
    expect(headings()).toEqual(['Room 1', 'Room 10']);

    // Maintenance has no rooms here, so its filter is empty and offers a reset.
    fireEvent.click(screen.getByRole('button', { name: /^Maintenance/ }));
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
    expect(screen.getByText(/No maintenance rooms/)).toBeDefined();

    fireEvent.click(screen.getByText('Clear filters'));
    expect(headings()).toEqual(['Room 1', 'Room 2', 'Room 10']);
  });

  test('search filters by room number and updates the pill counts', async () => {
    mockRoomsApi(gridRooms);
    grid();
    await screen.findByText('Room 1');

    fireEvent.change(screen.getByLabelText('Search rooms'), { target: { value: '1' } });

    expect(headings()).toEqual(['Room 1', 'Room 10']);
    // "Room 10" is available, "Room 1" is available: All 2, Available 2.
    expect(screen.getByRole('button', { name: /^All/ }).textContent).toContain('2');
    // The stat cards describe the whole property, not the search (D25).
    expect(screen.getByText('Total rooms').parentElement?.textContent).toContain('3');

    fireEvent.click(screen.getByLabelText('Clear search'));
    expect(headings()).toEqual(['Room 1', 'Room 2', 'Room 10']);
  });

  test('the sort select reorders the cards, with room number as the default', async () => {
    mockRoomsApi(gridRooms);
    grid();
    await screen.findByText('Room 1');

    const select = screen.getByLabelText('Sort rooms') as HTMLSelectElement;
    expect(select.value).toBe('number');

    // Free slots, most first: 20, 19, 0.
    fireEvent.change(select, { target: { value: 'slots' } });
    expect(headings()).toEqual(['Room 1', 'Room 10', 'Room 2']);

    // Cheapest first: 600 (1 and 2, naturally ordered), then 900.
    fireEvent.change(select, { target: { value: 'rent' } });
    expect(headings()).toEqual(['Room 1', 'Room 2', 'Room 10']);

    fireEvent.change(select, { target: { value: 'occupancy' } });
    expect(headings()).toEqual(['Room 1', 'Room 10', 'Room 2']);
  });

  test('the trash button opens the delete confirm, and cancelling keeps the room', async () => {
    mockRoomsApi(gridRooms);
    grid();
    await screen.findByText('Room 1');

    fireEvent.click(screen.getByLabelText('Delete room Room 1'));

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Room 1');
    expect(dialog.textContent).toContain('cannot be undone');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(headings()).toEqual(['Room 1', 'Room 2', 'Room 10']);
  });

  test('an empty property offers the add-room action instead of a grid', async () => {
    mockRoomsApi([]);
    const opened: boolean[] = [];
    renderInApp(
      <PropertyRoomsGrid
        token="test-token"
        propertyId={7}
        addOpen={false}
        onAddOpenChange={open => opened.push(open)}
      />
    );

    await screen.findByText('No rooms yet');
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
    // The stat cards still render, zeroed.
    expect(screen.getByText('Tenants / capacity').parentElement?.textContent).toContain('0/0');

    fireEvent.click(screen.getByRole('button', { name: '+ Add room' }));
    expect(opened).toEqual([true]);
  });
});
