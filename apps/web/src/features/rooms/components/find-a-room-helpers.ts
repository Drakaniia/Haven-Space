import type { PublicListingsFilters } from '@haven-space/contracts/listings';

export const DEFAULT_FILTERS: PublicListingsFilters = { sort_by: 'newest', limit: 20, offset: 0 };

export const PRICE_OPTIONS = [
  { value: 'any', label: 'Any price' },
  { value: '0-3000', label: '₱0 – ₱3,000' },
  { value: '3000-5000', label: '₱3,000 – ₱5,000' },
  { value: '5000-8000', label: '₱5,000 – ₱8,000' },
  { value: '8000+', label: '₱8,000 and up' },
];

/** The price-range select value for a min/max pair: `min-max`, `min+`, or `any`. */
export function priceRangeValue(min?: number, max?: number): string {
  if (max != null) return `${min ?? 0}-${max}`;
  return min != null ? `${min}+` : 'any';
}

/** `PRICE_OPTIONS`, plus the current range when it is not a preset (e.g. from a Haven AI link). */
export function priceOptions(current: string): { value: string; label: string }[] {
  if (PRICE_OPTIONS.some(option => option.value === current)) return PRICE_OPTIONS;
  const [min, max] = current.replace('+', '').split('-').map(Number);
  const peso = (value: number) => `₱${value.toLocaleString()}`;
  const label =
    max != null && !Number.isNaN(max) ? `${peso(min)} – ${peso(max)}` : `${peso(min)} and up`;
  return [...PRICE_OPTIONS, { value: current, label }];
}

export const TYPE_OPTIONS = [
  { value: 'any', label: 'Any property type' },
  { value: 'boarding-house', label: 'Boarding house' },
  { value: 'dormitory', label: 'Dormitory' },
  { value: 'apartment', label: 'Apartment' },
  { value: 'studio-unit', label: 'Studio unit' },
  { value: 'others', label: 'Others' },
];

export const SORT_OPTIONS = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'price-low', label: 'Price: low to high' },
  { value: 'price-high', label: 'Price: high to low' },
  { value: 'newest', label: 'Newest listings' },
];

export const AMENITY_OPTIONS = [
  'WiFi',
  'Air conditioning',
  'Furnished',
  'Parking',
  'Laundry',
  'Kitchen',
  'CCTV',
  'Security',
];

// Values must match the filenames in apps/web/public/assets/svg exactly — the
// dev server and Cloudflare Pages are case-sensitive, so a wrong name 404s the icon.
const AMENITY_ICONS: Record<string, string> = {
  wifi: 'wfifi',
  'Air conditioning': 'aircon',
  ac: 'aircon',
  furnished: 'furnished',
  parking: 'parking',
  laundry: 'Laundry',
  kitchen: 'Kitchen',
  cctv: 'cctv',
  security: 'shieldCheck',
};

export function amenityIcon(amenity: string): string {
  const key = amenity.toLowerCase();
  return AMENITY_ICONS[key] ?? AMENITY_ICONS[amenity] ?? 'checkSimple';
}

/** The loader's first page is only valid for the default query, never for a filtered one. */
export function isDefaultQuery(filters: PublicListingsFilters): boolean {
  return (
    !filters.search &&
    filters.price_min === undefined &&
    filters.price_max === undefined &&
    (filters.sort_by ?? 'newest') === DEFAULT_FILTERS.sort_by &&
    (filters.offset ?? 0) === 0 &&
    (filters.limit ?? 20) === DEFAULT_FILTERS.limit
  );
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}
