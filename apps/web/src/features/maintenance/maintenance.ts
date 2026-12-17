import type {
  MaintenanceCategory,
  MaintenanceLocation,
  MaintenancePriority,
  MaintenanceRequestSummary,
  MaintenanceStatus,
} from '@haven-space/contracts/maintenance';

export const CATEGORY_LABELS: Record<MaintenanceCategory, string> = {
  electrical: 'Electrical',
  plumbing: 'Plumbing',
  lighting: 'Lighting',
  furniture: 'Furniture',
  appliances: 'Appliances',
  structural: 'Structural',
  water_supply: 'Water Supply',
  bathroom: 'Bathroom',
  cleanliness: 'Cleanliness',
  internet: 'Internet or Connectivity',
  other: 'Other',
};

export const LOCATION_LABELS: Record<MaintenanceLocation, string> = {
  my_room: 'My Room',
  shared_bathroom: 'Shared Bathroom',
  kitchen: 'Kitchen',
  hallway: 'Hallway',
  common_area: 'Common Area',
  water_system: 'Water System',
  other: 'Other Location',
};

export const PRIORITY_LABELS: Record<MaintenancePriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const STATUS_LABELS: Record<MaintenanceStatus, string> = {
  submitted: 'Submitted',
  acknowledged: 'Acknowledged',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

/** The landlord's button for moving a request to `status`. */
export const ACTION_LABELS: Partial<Record<MaintenanceStatus, string>> = {
  acknowledged: 'Acknowledge',
  in_progress: 'Start work',
  resolved: 'Mark resolved',
  rejected: 'Reject',
};

export const URGENT_WARNING =
  'Urgent is for electrical hazards, serious leaks and safety concerns. It does not replace calling emergency services or contacting your landlord directly.';

export const EMPTY_TITLE = 'No Maintenance Requests Yet';
export const EMPTY_TEXT =
  "You haven't submitted any maintenance requests yet. If you notice something that needs repair or attention in your room or boarding house, let your landlord know by submitting a maintenance request.";

export const MAX_PHOTOS = 5;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Returns an error message, or null when every file is acceptable. */
export function validatePhotos(existing: number, incoming: File[]): string | null {
  if (existing + incoming.length > MAX_PHOTOS) return `You can attach up to ${MAX_PHOTOS} photos.`;
  if (incoming.some(file => !PHOTO_TYPES.includes(file.type)))
    return 'Photos must be JPG, PNG or WebP.';
  if (incoming.some(file => file.size > MAX_PHOTO_BYTES)) return 'Each photo must be under 5MB.';

  return null;
}

export function categoryLabel(r: Pick<MaintenanceRequestSummary, 'category' | 'category_other'>) {
  return r.category === 'other' && r.category_other
    ? `Other: ${r.category_other}`
    : CATEGORY_LABELS[r.category];
}

export function locationLabel(r: Pick<MaintenanceRequestSummary, 'location' | 'location_detail'>) {
  return r.location_detail
    ? `${LOCATION_LABELS[r.location]} (${r.location_detail})`
    : LOCATION_LABELS[r.location];
}

export interface RequestFormValues {
  title: string;
  category: MaintenanceCategory | '';
  categoryOther: string;
  location: MaintenanceLocation | '';
  locationDetail: string;
  description: string;
}

/** Field name -> message; empty object means valid. */
export function validateRequestForm(values: RequestFormValues): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!values.title.trim()) errors.title = 'Enter a short title.';
  if (!values.category) errors.category = 'Choose a category.';
  if (values.category === 'other' && !values.categoryOther.trim())
    errors.categoryOther = 'Describe the category.';
  if (!values.location) errors.location = 'Choose where the issue is.';
  if (values.location && values.location !== 'my_room' && !values.locationDetail.trim())
    errors.locationDetail = 'Add a few details about the location.';
  if (!values.description.trim()) errors.description = 'Describe the issue.';

  return errors;
}
