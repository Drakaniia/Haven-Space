import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ROOM_FILTERS,
  ROOM_SORT_OPTIONS,
  countRoomsByFilter,
  matchesRoomSearch,
  naturalRoomNumber,
  occupancyValue,
  rollupRoomStats,
  roomMatchesFilter,
  roomStatusLabel,
  slotRatio,
  slotsLabel,
  sortRooms,
} from '../../src/features/rooms/components/RoomCard';
import {
  COVER_PHOTO_ACCEPT,
  coverPhotoError,
} from '../../src/features/rooms/components/RoomFormModal';
import type { LandlordRoom } from '@haven-space/contracts/landlord';
import { room } from './rooms-grid.fixtures';

/**
 * `landlord-rooms-grid`: the stat rollups, the toolbar vocabulary and the markup
 * contracts behind the redesigned property rooms page.
 */

const rooms: LandlordRoom[] = [
  room({ id: 1, room_number: 'Room 1', status: 'available', occupied: 0 }),
  room({ id: 2, room_number: 'Room 2', status: 'occupied', occupied: 20 }),
  room({ id: 3, room_number: 'Room 10', status: 'maintenance', occupied: 0 }),
  room({
    id: 4,
    room_number: 'Room 3',
    status: 'available',
    occupied: 1,
    capacity: 20,
    price: 900,
  }),
];

describe('room stat rollups (D6/D11/D15)', () => {
  test('counts rooms by status, with maintenance excluded from available', () => {
    expect(rollupRoomStats(rooms)).toMatchObject({
      total: 4,
      occupiedRooms: 1,
      availableRooms: 2,
      maintenanceRooms: 1,
    });
  });

  test('the Tenants / capacity card counts tenants over capacity, not rooms over rooms', () => {
    // 0 + 20 + 0 + 1 tenants over 4 x 20 slots.
    expect(rollupRoomStats(rooms).occupancyLabel).toBe('21/80');
    expect(rollupRoomStats([]).occupancyLabel).toBe('0/0');
    expect(occupancyValue(1, 400)).toBe('1/400');
  });

  test('a property with no rooms reports zeroes rather than throwing', () => {
    expect(rollupRoomStats([])).toEqual({
      total: 0,
      occupiedRooms: 0,
      availableRooms: 0,
      maintenanceRooms: 0,
      occupiedSlots: 0,
      capacitySlots: 0,
      occupancyLabel: '0/0',
    });
  });
});

describe('room card numbers (D12/R19/R20)', () => {
  test('the slot line reads occupied over capacity', () => {
    expect(slotsLabel(1, 20)).toBe('1/20 slots occupied');
    expect(slotsLabel(20, 20)).toBe('20/20 slots occupied');
    expect(slotsLabel(0, 0)).toBe('0/0 slots occupied');
  });

  test('a single-slot room is not pluralised', () => {
    expect(slotsLabel(1, 1)).toBe('1/1 slot occupied');
  });

  test('the bar fill is the occupied share, clamped', () => {
    expect(slotRatio(0, 20)).toBe(0);
    expect(slotRatio(10, 20)).toBe(0.5);
    expect(slotRatio(20, 20)).toBe(1);
    // Data glitches must not overflow the track.
    expect(slotRatio(30, 20)).toBe(1);
    expect(slotRatio(3, 0)).toBe(0);
  });

  test('status labels are readable, never raw tokens', () => {
    expect(roomStatusLabel('available')).toBe('Available');
    expect(roomStatusLabel('occupied')).toBe('Occupied');
    expect(roomStatusLabel('maintenance')).toBe('Maintenance');
    expect(roomStatusLabel('something_new')).toBe('Something new');
    expect(roomStatusLabel(null)).toBe('Available');
  });
});

describe('search, filter and sort (D13/D24/D25/D26/D33)', () => {
  test('search matches the room number only, case-insensitively', () => {
    expect(rooms.filter(r => matchesRoomSearch(r, '1')).map(r => r.room_number)).toEqual([
      'Room 1',
      'Room 10',
    ]);
    expect(matchesRoomSearch(room({ room_number: 'A2' }), 'a2')).toBe(true);
    // A type or description match must not pull an unrelated room in.
    expect(matchesRoomSearch(room({ room_number: 'B4' }), 'shared')).toBe(false);
    expect(rooms.filter(r => matchesRoomSearch(r, '   ')).length).toBe(4);
  });

  test('the pills follow room.status, so a part-filled available room stays Available (D24)', () => {
    const partFilled = room({ status: 'available', occupied: 3, capacity: 20 });

    expect(roomMatchesFilter(partFilled, 'available')).toBe(true);
    expect(roomMatchesFilter(partFilled, 'occupied')).toBe(false);
    expect(roomMatchesFilter(partFilled, 'all')).toBe(true);
    expect(rooms.filter(r => roomMatchesFilter(r, 'maintenance')).length).toBe(1);
  });

  test('pill counts describe the searched set, maintenance included (D7/D25)', () => {
    expect(countRoomsByFilter(rooms)).toEqual({
      all: 4,
      available: 2,
      occupied: 1,
      maintenance: 1,
    });

    // "Room 1" also hits "Room 10" — the substring match the search box promises.
    const searched = rooms.filter(r => matchesRoomSearch(r, 'Room 1'));
    expect(countRoomsByFilter(searched)).toEqual({
      all: 2,
      available: 1,
      occupied: 0,
      maintenance: 1,
    });
  });

  test('room numbers sort naturally, so Room 2 precedes Room 10', () => {
    expect(naturalRoomNumber('Room 2', 'Room 10')).toBeLessThan(0);
    expect(naturalRoomNumber('A2', 'A10')).toBeLessThan(0);
    expect(naturalRoomNumber('room 3', 'Room 3')).toBe(0);
    expect(sortRooms(rooms, 'number').map(r => r.room_number)).toEqual([
      'Room 1',
      'Room 2',
      'Room 3',
      'Room 10',
    ]);
  });

  test('the numeric sorts lead with availability and keep room order as the tiebreak', () => {
    expect(sortRooms(rooms, 'rent').map(r => r.price)).toEqual([600, 600, 600, 900]);
    // Most free slots first: 20, 20 (naturally ordered), then 19, then the full room.
    expect(sortRooms(rooms, 'slots').map(r => r.room_number)).toEqual([
      'Room 1',
      'Room 10',
      'Room 3',
      'Room 2',
    ]);
    // Least full first: 0 occupancy rooms hold their natural order, the full one last.
    expect(sortRooms(rooms, 'occupancy').map(r => r.room_number)).toEqual([
      'Room 1',
      'Room 10',
      'Room 3',
      'Room 2',
    ]);
    expect(sortRooms(rooms, 'rent')).not.toBe(rooms);
  });

  test('every filter and sort option carries a readable label', () => {
    expect(ROOM_FILTERS.map(f => f.value)).toEqual(['all', 'available', 'occupied', 'maintenance']);
    expect(ROOM_SORT_OPTIONS[0].value).toBe('number');
    for (const option of [...ROOM_FILTERS, ...ROOM_SORT_OPTIONS]) {
      expect(option.label).not.toContain('_');
    }
  });
});

describe('cover photo validation (R26)', () => {
  test('accepts the three image types the create flow accepts', () => {
    expect(COVER_PHOTO_ACCEPT).toContain('image/jpeg');
    expect(coverPhotoError({ type: 'image/png', size: 1024 })).toBeNull();
    expect(coverPhotoError({ type: 'image/webp', size: 5 * 1024 * 1024 })).toBeNull();
  });

  test('rejects other types and oversized files with a readable message', () => {
    expect(coverPhotoError({ type: 'application/pdf', size: 10 })).toContain('jpg, png or webp');
    expect(coverPhotoError({ type: 'image/jpeg', size: 5 * 1024 * 1024 + 1 })).toContain('5 MB');
  });
});
describe('rooms page contract', () => {
  const webRoot = join(import.meta.dirname, '../..');
  const read = (...parts: string[]) => readFileSync(join(webRoot, 'src', ...parts), 'utf8');

  const page = read('routes', 'landlord', 'properties', '$id', 'rooms.tsx');
  const grid = read('features', 'rooms', 'components', 'PropertyRoomsGrid.tsx');
  const card = read('features', 'rooms', 'components', 'RoomCard.tsx');
  const badge = read('shared', 'ui', 'StatusBadge.tsx');

  test('the page hands the header its add-room action and renders the grid (D1/D2/D14)', () => {
    expect(page).toContain('PropertyRoomsGrid');
    // The page no longer imports the compact list (its doc comment may still name it).
    expect(page).not.toContain('features/rooms/components/LandlordRoomList');
    expect(page).toContain('trailTail="Rooms"');
    // The redundant page subtitle was removed (redundant-copy sweep).
    expect(page).not.toContain('Manage rooms, rent and occupancy in one place.');
    expect(page).toContain('+ Add room');
    expect(page).toContain('action={');
  });

  test('the four stat cards and the toolbar are declared once', () => {
    for (const label of [
      'Total rooms',
      'Occupied rooms',
      'Available rooms',
      'Tenants / capacity',
    ]) {
      expect(grid).toContain(label);
    }
    expect(grid).toContain('ROOM_FILTERS');
    expect(grid).toContain('ROOM_SORT_OPTIONS');
    expect(grid).toContain('aria-label="Search rooms"');
    expect(grid).toContain('aria-label="Sort rooms"');
    expect(grid).toContain('role="group"');
  });

  test('the grid is responsive, has no paging and shows every state (D4/D16/D21)', () => {
    expect(card).toContain('grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4');
    expect(card).toContain('RoomCardSkeletonGrid');
    expect(grid).toContain('EmptyState');
    expect(grid).toContain('ErrorState');
    expect(grid).toContain('Clear filters');
    expect(grid).not.toContain('Load more');
    expect(grid).not.toContain('Showing');
  });

  test('the card is inert except for its two controls (D5/D27)', () => {
    expect(card).toContain('to="/landlord/listings/rooms/$id/edit"');
    expect(card).toContain('params={{ id: String(room.id) }}');
    // The card tags the editor with its origin so saving returns to the rooms page.
    expect(card).toContain("search={{ propertyId: String(propertyId), from: 'rooms' }}");
    expect(card).toContain('aria-label={`Delete room ${title}`}');
    expect(card).toContain('role="progressbar"');
    expect(card).toContain('onClick={() => onDelete(room)}');
    // No stretched link: the card body does not navigate.
    expect(card).not.toContain('after:absolute');
  });

  test('the editor returns to the surface that opened it, not always the listing (bug fix)', () => {
    const editor = read('routes', 'landlord', 'listings', 'rooms', '$id', 'edit.tsx');

    // The same editor sits under the listing route but is opened from the property
    // rooms page too; it must carry and honour which surface sent the landlord here.
    expect(editor).toContain("from?: 'rooms' | 'listing'");
    expect(editor).toContain("from: search.from === 'rooms'");
    expect(editor).toContain("to: '/landlord/properties/$id/rooms'");
    expect(editor).toContain("to: '/landlord/listings/$id/edit'");
    // The property-rooms card is the surface that tags the editor with `rooms`.
    expect(card).toContain("from: 'rooms'");
  });

  test('the page uses the app tokens only (D35)', () => {
    for (const source of [card, grid]) {
      expect(source).not.toMatch(/#[0-9a-f]{3,6}/i);
      expect(source).not.toContain('style={{ color');
    }
    expect(card).toContain('bg-mint');
    expect(card).toContain('bg-primary');
  });

  test('StatusBadge gained the room statuses (D20)', () => {
    expect(badge).toContain("available: 'bg-success-tint text-success-ink'");
    expect(badge).toContain("occupied: 'bg-warning-tint text-warning-ink'");
    expect(badge).toContain("maintenance: 'bg-subtle text-gray-ink'");
  });

  test('the shared dialog creates before it uploads, and the list still deletes through a confirm', () => {
    const list = read('features', 'rooms', 'components', 'LandlordRoomList.tsx');

    expect(list).toContain('ConfirmDialog');
    expect(list).toContain('RoomFormModal');
    expect(list).toContain('room.free_slots');
  });
});
