/**
 * Roommate compatibility (issue #101).
 *
 * Two steps, kept apart on purpose:
 * 1. Eligibility: hard rules. Gender preferences and strict smoking preferences
 *    are checked in both directions; a failure hides the pair from each other.
 * 2. Score: a transparent weighted sum (weights below add to 100). Location and
 *    budget carry the most weight. The score is a guide, not a promise.
 */

export interface MatchProfile {
  gender: 'male' | 'female' | 'other';
  preferred_roommate_gender: 'male' | 'female' | 'any';
  preferred_city: string;
  budget_min: number;
  budget_max: number;
  move_in_date: string;
  sleep_schedule: 'early' | 'night' | 'flexible';
  cleanliness: 'very' | 'moderate' | 'flexible';
  smoking: 'smoker' | 'non_smoker';
  smoking_strict: boolean | number;
  environment: 'quiet' | 'moderate' | 'flexible';
  social: 'introverted' | 'balanced' | 'outgoing';
}

export interface MatchResult {
  eligible: boolean;
  score: number;
  reasons: string[];
  differences: string[];
}

export const MATCH_WEIGHTS = {
  location: 20,
  budget: 20,
  gender: 10,
  move_in: 10,
  sleep: 10,
  cleanliness: 10,
  environment: 8,
  social: 7,
  smoking: 5,
} as const;

const DAY_MS = 86_400_000;

function acceptsGender(viewer: MatchProfile, other: MatchProfile): boolean {
  return (
    viewer.preferred_roommate_gender === 'any' || viewer.preferred_roommate_gender === other.gender
  );
}

function acceptsSmoking(viewer: MatchProfile, other: MatchProfile): boolean {
  return !viewer.smoking_strict || viewer.smoking === other.smoking;
}

export function isEligiblePair(a: MatchProfile, b: MatchProfile): boolean {
  return acceptsGender(a, b) && acceptsGender(b, a) && acceptsSmoking(a, b) && acceptsSmoking(b, a);
}

/** Share of the narrower budget range that both people can afford (0–1). */
export function budgetOverlap(a: MatchProfile, b: MatchProfile): number {
  const low = Math.max(a.budget_min, b.budget_min);
  const high = Math.min(a.budget_max, b.budget_max);

  if (low > high) {
    return 0;
  }

  const narrower = Math.min(a.budget_max - a.budget_min, b.budget_max - b.budget_min);
  return narrower <= 0 ? 1 : Math.min(1, (high - low) / narrower);
}

function moveInFactor(a: string, b: string): number {
  const days = Math.abs(Date.parse(a) - Date.parse(b)) / DAY_MS;

  if (!Number.isFinite(days)) return 0;
  if (days <= 14) return 1;
  if (days <= 30) return 0.7;
  if (days <= 60) return 0.4;
  return 0;
}

/**
 * Ordered three-step scales: the same answer scores 1, a neighbouring answer
 * 0.5, opposite ends 0. "flexible" fits anything at 0.6.
 */
function scaleFactor(order: readonly string[], a: string, b: string): number {
  if (a === b) return 1;
  if (a === 'flexible' || b === 'flexible') return 0.6;
  return Math.abs(order.indexOf(a) - order.indexOf(b)) === 1 ? 0.5 : 0;
}

const SLEEP_ORDER = ['early', 'flexible', 'night'] as const;
const CLEAN_ORDER = ['very', 'moderate', 'flexible'] as const;
const ENVIRONMENT_ORDER = ['quiet', 'moderate', 'flexible'] as const;
const SOCIAL_ORDER = ['introverted', 'balanced', 'outgoing'] as const;

const SLEEP_LABEL = { early: 'early sleepers', night: 'night owls', flexible: 'flexible sleepers' };
const ENVIRONMENT_LABEL = {
  quiet: 'a quiet environment',
  moderate: 'a moderate noise level',
  flexible: 'a flexible environment',
};

export function sameCity(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function computeMatch(viewer: MatchProfile, other: MatchProfile): MatchResult {
  const reasons: string[] = [];
  const differences: string[] = [];
  const eligible = isEligiblePair(viewer, other);
  let score = 0;

  const add = (weight: number, factor: number, good: string, bad: string) => {
    score += weight * factor;
    if (factor >= 0.7) reasons.push(good);
    else if (factor < 0.5) differences.push(bad);
  };

  add(
    MATCH_WEIGHTS.location,
    sameCity(viewer.preferred_city, other.preferred_city) ? 1 : 0,
    `Same preferred location (${other.preferred_city.trim()})`,
    'Different preferred locations'
  );
  add(
    MATCH_WEIGHTS.budget,
    budgetOverlap(viewer, other),
    'Similar monthly budget',
    'Monthly budgets barely overlap'
  );
  add(
    MATCH_WEIGHTS.gender,
    eligible ? 1 : 0,
    'Roommate gender preferences fit',
    'Roommate gender preferences do not fit'
  );
  add(
    MATCH_WEIGHTS.move_in,
    moveInFactor(viewer.move_in_date, other.move_in_date),
    'Close move-in dates',
    'Move-in dates are far apart'
  );
  add(
    MATCH_WEIGHTS.sleep,
    scaleFactor(SLEEP_ORDER, viewer.sleep_schedule, other.sleep_schedule),
    viewer.sleep_schedule === other.sleep_schedule
      ? `Both are ${SLEEP_LABEL[viewer.sleep_schedule]}`
      : 'Similar sleeping schedules',
    'Different sleeping schedules'
  );
  add(
    MATCH_WEIGHTS.cleanliness,
    scaleFactor(CLEAN_ORDER, viewer.cleanliness, other.cleanliness),
    'Similar cleanliness habits',
    'Different cleanliness habits'
  );
  add(
    MATCH_WEIGHTS.environment,
    scaleFactor(ENVIRONMENT_ORDER, viewer.environment, other.environment),
    viewer.environment === other.environment
      ? `Both prefer ${ENVIRONMENT_LABEL[viewer.environment]}`
      : 'Compatible study or work environment',
    'Different noise preferences'
  );
  add(
    MATCH_WEIGHTS.social,
    scaleFactor(SOCIAL_ORDER, viewer.social, other.social),
    'Similar social style',
    'Different social styles'
  );
  add(
    MATCH_WEIGHTS.smoking,
    viewer.smoking === other.smoking ? 1 : 0,
    viewer.smoking === 'smoker' ? 'Both smoke' : 'Both are non-smokers',
    'Different smoking habits'
  );

  return { eligible, score: Math.round(score), reasons, differences };
}
