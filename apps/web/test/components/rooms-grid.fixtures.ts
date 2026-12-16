import type { LandlordRoom } from '@haven-space/contracts/landlord';

export function room(overrides: Partial<LandlordRoom> = {}): LandlordRoom {
  const draft = {
    id: 1,
    property_id: 7,
    room_number: 'Room 1',
    room_type: 'shared',
    description: null,
    price: 600,
    deposit: 0,
    status: 'available',
    capacity: 20,
    occupied: 0,
    free_slots: 20,
    size: null,
    cover_photo: null,
    photos: [],
    created_at: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };

  // Keep the fixture internally consistent so the slot sorts mean something.
  return { ...draft, free_slots: Math.max(0, draft.capacity - draft.occupied) };
}
