import type { LandlordBoarder } from '@haven-space/contracts/landlord';

export interface BoarderForm {
  id: number | null;
  first_name: string;
  last_name: string;
  email: string;
  room_id: string;
  move_in_date: string;
}

export const EMPTY_FORM: BoarderForm = {
  id: null,
  first_name: '',
  last_name: '',
  email: '',
  room_id: '',
  move_in_date: '',
};

export type StatusFilter = 'all' | 'staying' | 'leaving';

export const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'staying', label: 'Staying' },
  { value: 'leaving', label: 'Leaving' },
];

export function fullName(row: Pick<LandlordBoarder, 'first_name' | 'last_name'>): string {
  return `${row.first_name} ${row.last_name}`.trim();
}

export function initials(row: Pick<LandlordBoarder, 'first_name' | 'last_name'>): string {
  return `${row.first_name[0] ?? ''}${row.last_name[0] ?? ''}`.toUpperCase();
}

export function isLeaving(row: LandlordBoarder): boolean {
  return row.leave_request_status === 'pending' || row.leave_request_status === 'approved';
}
