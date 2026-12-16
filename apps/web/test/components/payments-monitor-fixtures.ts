import type { TrackerRow } from '@haven-space/contracts/payments';

export function row(overrides: Partial<TrackerRow> = {}): TrackerRow {
  return {
    application_id: 1,
    boarder_id: 2,
    boarder_name: 'Maria Santos',
    room_id: 100,
    room_number: 'Room 01',
    room_occupied: 1,
    room_capacity: 2,
    move_in_date: '2026-01-15',
    monthly_rent: 4000,
    next_due_date: '2026-10-05',
    days_remaining: null,
    days_overdue: null,
    status: 'paid',
    status_label: 'Paid',
    current_charge_id: null,
    amount_due: 0,
    last_payment: null,
    has_pending_claim: false,
    pending_claim_charge_id: null,
    has_rejected_claim: false,
    reminder_sent_at: null,
    other_open_charges: 0,
    can_remind: false,
    ...overrides,
  };
}
