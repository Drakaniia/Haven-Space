export const MAINTENANCE_CATEGORIES = [
  'electrical',
  'plumbing',
  'lighting',
  'furniture',
  'appliances',
  'structural',
  'water_supply',
  'bathroom',
  'cleanliness',
  'internet',
  'other',
] as const;
export type MaintenanceCategory = (typeof MAINTENANCE_CATEGORIES)[number];

export const MAINTENANCE_LOCATIONS = [
  'my_room',
  'shared_bathroom',
  'kitchen',
  'hallway',
  'common_area',
  'water_system',
  'other',
] as const;
export type MaintenanceLocation = (typeof MAINTENANCE_LOCATIONS)[number];

export const MAINTENANCE_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type MaintenancePriority = (typeof MAINTENANCE_PRIORITIES)[number];

export const MAINTENANCE_STATUSES = [
  'submitted',
  'acknowledged',
  'in_progress',
  'resolved',
  'rejected',
  'cancelled',
] as const;
export type MaintenanceStatus = (typeof MAINTENANCE_STATUSES)[number];

/** Landlord transitions; boarders may only cancel from `submitted` or `acknowledged`. Final states have none. */
export const MAINTENANCE_TRANSITIONS: Record<MaintenanceStatus, MaintenanceStatus[]> = {
  submitted: ['acknowledged', 'rejected'],
  acknowledged: ['in_progress', 'rejected'],
  in_progress: ['resolved', 'rejected'],
  resolved: [],
  rejected: [],
  cancelled: [],
};
export const BOARDER_CANCELLABLE: MaintenanceStatus[] = ['submitted', 'acknowledged'];

export interface MaintenancePhoto {
  id: number;
  url: string;
  file_name: string | null;
  comment_id: number | null;
}

export interface MaintenanceComment {
  id: number;
  request_id: number;
  author_id: number | null;
  author_name: string;
  author_role: 'boarder' | 'landlord' | 'admin';
  body: string;
  photos: MaintenancePhoto[];
  created_at: string;
}

export interface MaintenanceStatusEvent {
  id: number;
  from_status: MaintenanceStatus | null;
  to_status: MaintenanceStatus;
  note: string | null;
  actor_id: number | null;
  actor_name: string;
  created_at: string;
}

export interface MaintenanceRequestSummary {
  id: number;
  reference: string;
  title: string;
  category: MaintenanceCategory;
  category_other: string | null;
  location: MaintenanceLocation;
  location_detail: string | null;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  boarder_id: number | null;
  boarder_name: string;
  property_id: number;
  property_name: string;
  room_id: number | null;
  room_label: string | null;
  comment_count: number;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export interface MaintenanceRequestDetail extends MaintenanceRequestSummary {
  description: string;
  resolution_note: string | null;
  rejection_reason: string | null;
  photos: MaintenancePhoto[];
  comments: MaintenanceComment[];
  history: MaintenanceStatusEvent[];
  /** Statuses the viewer may move this request to right now. */
  allowed_actions: MaintenanceStatus[];
}

export interface MaintenanceCounts {
  total: number;
  submitted: number;
  acknowledged: number;
  in_progress: number;
  resolved: number;
  rejected: number;
  cancelled: number;
}

export interface CreateMaintenanceRequestBody {
  title: string;
  category: MaintenanceCategory;
  category_other?: string | null;
  location: MaintenanceLocation;
  location_detail?: string | null;
  description: string;
  priority: MaintenancePriority;
}

export interface UpdateMaintenanceStatusBody {
  status: Exclude<MaintenanceStatus, 'submitted' | 'cancelled'>;
  /** Required for `rejected`; optional completion note for `resolved`. */
  note?: string | null;
}

export interface MaintenanceListQuery {
  status?: MaintenanceStatus;
  category?: MaintenanceCategory;
  priority?: MaintenancePriority;
  property_id?: number;
  room_id?: number;
  from?: string;
  to?: string;
  q?: string;
}
