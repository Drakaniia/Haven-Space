/**
 * Reads a Haven AI chat message as a room search: price limits, a known location, amenities and
 * sort words. Pure, so the chat route can match real listings before asking the model to answer.
 */

export type RoomSort = 'price-low' | 'price-high' | 'newest';

export interface RoomQuery {
  priceMin: number | null;
  priceMax: number | null;
  /** One of the known places passed in (a city or province), used as the listing search. */
  location: string | null;
  /** Labels from `AMENITY_PATTERNS`, matching Find a Room's amenity options. */
  amenities: string[];
  sortBy: RoomSort | null;
}

interface AmenityConcept {
  label: string;
  words: RegExp;
  /** ILIKE patterns for `amenities.amenity_name`. */
  patterns: string[];
}

const AMENITIES: AmenityConcept[] = [
  { label: 'WiFi', words: /\b(wi-?fi|internet)\b/, patterns: ['%wi%fi%', '%internet%'] },
  {
    label: 'Air conditioning',
    words: /\b(air[- ]?con\w*|a\/?c|aircon\w*)\b/,
    patterns: ['%air%con%', '%aircon%'],
  },
  { label: 'Furnished', words: /\bfurnish\w*/, patterns: ['%furnish%'] },
  { label: 'Parking', words: /\b(parking|garage)\b/, patterns: ['%parking%', '%garage%'] },
  { label: 'Laundry', words: /\b(laundry|washing machine)\b/, patterns: ['%laundry%', '%wash%'] },
  { label: 'Kitchen', words: /\b(kitchen|cooking)\b/, patterns: ['%kitchen%', '%cook%'] },
  { label: 'CCTV', words: /\bcctv\b/, patterns: ['%cctv%'] },
  { label: 'Security', words: /\b(security|guard)\b/, patterns: ['%security%', '%guard%'] },
];

/** ILIKE patterns per amenity label, for the listings repository. */
export const AMENITY_PATTERNS: Record<string, string[]> = Object.fromEntries(
  AMENITIES.map(amenity => [amenity.label, amenity.patterns])
);

// An amount: "5000", "5,000" (commas stripped first), "₱5000" (₱ becomes "php"), "4.5k".
const NUM = String.raw`(?:php\s*)?(\d+(?:\.\d+)?)\s*(k\b)?`;

const BETWEEN = new RegExp(String.raw`\b(?:between|from)\s*${NUM}\s*(?:and|to|-)\s*${NUM}`);
const RANGE = new RegExp(String.raw`${NUM}\s*(?:-|to)\s*${NUM}`);
const MAX_BEFORE = new RegExp(
  String.raw`\b(?:un?der|below|less than|lower than|cheaper than|no more than|not more than|at most|max(?:imum)?|up to|within|budget(?:\s+is|\s+of)?|afford)\s*(?:of\s*)?${NUM}`
);
const MAX_AFTER = new RegExp(String.raw`${NUM}\s*(?:and|or)\s*(?:below|under|less|lower)\b`);
const MIN_BEFORE = new RegExp(
  String.raw`\b(?:over|above|more than|greater than|at least|min(?:imum)?|starting (?:at|from)|from)\s*${NUM}`
);
const MIN_AFTER = new RegExp(String.raw`${NUM}\s*(?:and|or)\s*(?:above|up|more|over)\b`);
const AROUND = new RegExp(
  String.raw`\b(?:around|about|approx(?:imately)?|roughly|near|~)\s*${NUM}`
);

// Below this an amount is a count ("2 rooms"), not a monthly rent.
const MIN_PRICE = 100;

function amount(digits: string | undefined, k: string | undefined): number | null {
  if (!digits) return null;
  const value = Math.round(Number(digits) * (k ? 1000 : 1));
  return Number.isFinite(value) && value >= MIN_PRICE ? value : null;
}

function parsePrice(text: string): { priceMin: number | null; priceMax: number | null } {
  for (const pattern of [BETWEEN, RANGE]) {
    const match = pattern.exec(text);
    const a = amount(match?.[1], match?.[2]);
    const b = amount(match?.[3], match?.[4]);
    if (a !== null && b !== null) return { priceMin: Math.min(a, b), priceMax: Math.max(a, b) };
  }

  let priceMin: number | null = null;
  let priceMax: number | null = null;
  for (const pattern of [MAX_BEFORE, MAX_AFTER]) {
    const match = pattern.exec(text);
    priceMax ??= amount(match?.[1], match?.[2]);
  }
  for (const pattern of [MIN_BEFORE, MIN_AFTER]) {
    const match = pattern.exec(text);
    priceMin ??= amount(match?.[1], match?.[2]);
  }
  if (priceMin !== null || priceMax !== null) return { priceMin, priceMax };

  const around = AROUND.exec(text);
  const target = amount(around?.[1], around?.[2]);
  if (target !== null) {
    return { priceMin: Math.round(target * 0.8), priceMax: Math.round(target * 1.2) };
  }
  return { priceMin: null, priceMax: null };
}

function parseSort(text: string): RoomSort | null {
  if (/\b(most expensive|priciest|highest price|premium|luxur\w*)\b/.test(text)) {
    return 'price-high';
  }
  if (
    /\b(cheapest|cheap|most affordable|affordable|lowest price|least expensive|budget[- ]friendly)\b/.test(
      text
    )
  ) {
    return 'price-low';
  }
  if (/\b(newest|latest|most recent|new listings?)\b/.test(text)) return 'newest';
  return null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The longest known place named in the text; "Malaybalay" also matches "Malaybalay City". */
function parseLocation(text: string, places: string[]): string | null {
  let best: { place: string; length: number } | null = null;
  for (const place of places) {
    const full = place.toLowerCase().trim();
    const short = full
      .replace(/^(city of|municipality of)\s+/, '')
      .replace(/\s+city$/, '')
      .trim();
    for (const name of new Set([full, short])) {
      if (name.length < 3) continue;
      if (!new RegExp(String.raw`\b${escapeRegExp(name)}\b`).test(text)) continue;
      if (!best || name.length > best.length) best = { place, length: name.length };
    }
  }
  return best?.place ?? null;
}

/**
 * Returns the room search in `message`, or null when it names no price, known place, amenity or
 * sort word (then it is a general question, not a search).
 */
export function parseRoomQuery(message: string, places: string[]): RoomQuery | null {
  const text = message
    .toLowerCase()
    .replace(/₱/g, ' php ')
    .replace(/(\d),(?=\d{3}\b)/g, '$1');

  const query: RoomQuery = {
    ...parsePrice(text),
    location: parseLocation(text, places),
    amenities: AMENITIES.filter(amenity => amenity.words.test(text)).map(amenity => amenity.label),
    sortBy: parseSort(text),
  };

  const found =
    query.priceMin !== null ||
    query.priceMax !== null ||
    query.location !== null ||
    query.amenities.length > 0 ||
    query.sortBy !== null;
  return found ? query : null;
}
