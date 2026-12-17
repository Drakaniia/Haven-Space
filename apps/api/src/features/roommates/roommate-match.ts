/**
 * Roommate compatibility (issues #101, #112).
 *
 * Two steps, kept apart on purpose:
 * 1. Eligibility: hard rules. Gender preferences and strict smoking preferences
 *    are checked in both directions; a failure hides the pair from each other.
 * 2. Score: a transparent weighted average over the criteria both people have
 *    answered. A criterion someone has not shared is left out, not counted as a
 *    mismatch, and the weights of the remaining criteria are normalized to 100.
 *    Sleep, cleanliness and noise compare each person's habit with the other's
 *    stated preference, both ways; with no preference on either side they fall
 *    back to comparing the two habits. The score is a guide, not a promise.
 */

type SleepSchedule = 'early' | 'night' | 'flexible';
type Cleanliness = 'very' | 'moderate' | 'flexible';
type Environment = 'quiet' | 'moderate' | 'flexible';

export interface MatchProfile {
  gender: 'male' | 'female' | 'other';
  preferred_roommate_gender: 'male' | 'female' | 'any';
  preferred_city: string;
  budget_min: number;
  budget_max: number;
  move_in_date: string;
  sleep_schedule: SleepSchedule;
  cleanliness: Cleanliness;
  smoking: 'smoker' | 'non_smoker' | 'prefer_not_to_say';
  smoking_strict: boolean | number;
  environment: Environment;
  social: 'introverted' | 'balanced' | 'outgoing';
  drinking?: 'never' | 'occasionally' | 'frequently' | 'prefer_not_to_say' | null;
  visitors?: 'rarely' | 'sometimes' | 'frequently' | null;
  pets?: 'likes_pets' | 'dislikes_pets' | 'has_pets' | 'no_preference' | null;
  interests?: string[] | null;
  preferred_sleep_schedule?: SleepSchedule | null;
  preferred_cleanliness?: Cleanliness | null;
  preferred_environment?: Environment | null;
}

export type MatchCriterionKey = keyof typeof MATCH_WEIGHTS;

export interface MatchCriterion {
  key: MatchCriterionKey;
  label: string;
  /** 0–1 fit for this criterion. */
  factor: number;
  verdict: string;
}

export interface MatchResult {
  eligible: boolean;
  score: number;
  reasons: string[];
  differences: string[];
  /** Only criteria both people answered, in weight order. */
  breakdown: MatchCriterion[];
  shared_interests: string[];
}

export const MATCH_WEIGHTS = {
  location: 20,
  budget: 20,
  move_in: 10,
  sleep: 10,
  cleanliness: 10,
  interests: 10,
  environment: 8,
  social: 7,
  smoking: 5,
  drinking: 4,
  visitors: 3,
  pets: 3,
} as const;

const LABELS: Record<MatchCriterionKey, string> = {
  location: 'Preferred location',
  budget: 'Budget',
  move_in: 'Move-in date',
  sleep: 'Sleeping schedule',
  cleanliness: 'Cleanliness',
  interests: 'Shared interests',
  environment: 'Noise preference',
  social: 'Social style',
  smoking: 'Smoking',
  drinking: 'Drinking',
  visitors: 'Visitors',
  pets: 'Pets',
};

const DAY_MS = 86_400_000;

function acceptsGender(viewer: MatchProfile, other: MatchProfile): boolean {
  return (
    viewer.preferred_roommate_gender === 'any' || viewer.preferred_roommate_gender === other.gender
  );
}

/** Strict means "same smoking habit only"; it needs the viewer's own habit to be known. */
function acceptsSmoking(viewer: MatchProfile, other: MatchProfile): boolean {
  return (
    !viewer.smoking_strict ||
    viewer.smoking === 'prefer_not_to_say' ||
    viewer.smoking === other.smoking
  );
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

/** Each stated preference against the other person's habit, averaged; else habit vs habit. */
function twoWayFactor(
  order: readonly string[],
  aHabit: string,
  bHabit: string,
  aWants: string | null | undefined,
  bWants: string | null | undefined
): number {
  const directions: number[] = [];
  if (aWants) directions.push(scaleFactor(order, aWants, bHabit));
  if (bWants) directions.push(scaleFactor(order, bWants, aHabit));

  return directions.length
    ? directions.reduce((sum, value) => sum + value, 0) / directions.length
    : scaleFactor(order, aHabit, bHabit);
}

function petsFactor(a: string, b: string): number {
  const pair = new Set([a, b]);
  if (pair.has('dislikes_pets') && pair.has('has_pets')) return 0;
  if (pair.has('dislikes_pets') && pair.has('likes_pets')) return 0.5;
  return 1;
}

/** Case-insensitive overlap, in the other person's spelling. */
export function sharedInterests(a: string[] | null | undefined, b: string[] | null | undefined) {
  const mine = new Set((a ?? []).map(value => value.toLowerCase()));
  return (b ?? []).filter(value => mine.has(value.toLowerCase()));
}

function verdict(factor: number): string {
  if (factor >= 0.9) return 'Excellent match';
  if (factor >= 0.7) return 'Good match';
  if (factor >= 0.5) return 'Fair match';
  return 'Different';
}

const SLEEP_ORDER = ['early', 'flexible', 'night'] as const;
const CLEAN_ORDER = ['very', 'moderate', 'flexible'] as const;
const ENVIRONMENT_ORDER = ['quiet', 'moderate', 'flexible'] as const;
const SOCIAL_ORDER = ['introverted', 'balanced', 'outgoing'] as const;
const DRINKING_ORDER = ['never', 'occasionally', 'frequently'] as const;
const VISITORS_ORDER = ['rarely', 'sometimes', 'frequently'] as const;

const SLEEP_LABEL = { early: 'early sleepers', night: 'night owls', flexible: 'flexible sleepers' };
const ENVIRONMENT_LABEL = {
  quiet: 'a quiet environment',
  moderate: 'a moderate noise level',
  flexible: 'a flexible environment',
};

export function sameCity(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Answered and not withheld. */
const known = (value: string | null | undefined): value is string =>
  Boolean(value) && value !== 'prefer_not_to_say';

export function computeMatch(viewer: MatchProfile, other: MatchProfile): MatchResult {
  const reasons: string[] = [];
  const differences: string[] = [];
  const breakdown: MatchCriterion[] = [];
  const eligible = isEligiblePair(viewer, other);
  let earned = 0;
  let possible = 0;

  const add = (key: MatchCriterionKey, factor: number, good: string, bad: string) => {
    earned += MATCH_WEIGHTS[key] * factor;
    possible += MATCH_WEIGHTS[key];
    breakdown.push({ key, label: LABELS[key], factor, verdict: verdict(factor) });
    if (factor >= 0.7) reasons.push(good);
    else if (factor < 0.5) differences.push(bad);
  };

  add(
    'location',
    sameCity(viewer.preferred_city, other.preferred_city) ? 1 : 0,
    `Same preferred location (${other.preferred_city.trim()})`,
    'Different preferred locations'
  );
  add(
    'budget',
    budgetOverlap(viewer, other),
    'Similar monthly budget',
    'Monthly budgets barely overlap'
  );
  add(
    'move_in',
    moveInFactor(viewer.move_in_date, other.move_in_date),
    'Close move-in dates',
    'Move-in dates are far apart'
  );
  add(
    'sleep',
    twoWayFactor(
      SLEEP_ORDER,
      viewer.sleep_schedule,
      other.sleep_schedule,
      viewer.preferred_sleep_schedule,
      other.preferred_sleep_schedule
    ),
    viewer.sleep_schedule === other.sleep_schedule
      ? `Both are ${SLEEP_LABEL[viewer.sleep_schedule]}`
      : 'Sleeping schedules fit',
    'Different sleeping schedules'
  );
  add(
    'cleanliness',
    twoWayFactor(
      CLEAN_ORDER,
      viewer.cleanliness,
      other.cleanliness,
      viewer.preferred_cleanliness,
      other.preferred_cleanliness
    ),
    'Cleanliness habits fit',
    'Different cleanliness habits'
  );

  const shared = sharedInterests(viewer.interests, other.interests);
  if (viewer.interests?.length && other.interests?.length) {
    add(
      'interests',
      Math.min(1, shared.length / 3),
      `${shared.length} shared interest${shared.length === 1 ? '' : 's'}`,
      'Few shared interests'
    );
  }

  add(
    'environment',
    twoWayFactor(
      ENVIRONMENT_ORDER,
      viewer.environment,
      other.environment,
      viewer.preferred_environment,
      other.preferred_environment
    ),
    viewer.environment === other.environment
      ? `Both prefer ${ENVIRONMENT_LABEL[viewer.environment]}`
      : 'Compatible noise preferences',
    'Different noise preferences'
  );
  add(
    'social',
    scaleFactor(SOCIAL_ORDER, viewer.social, other.social),
    'Similar social style',
    'Different social styles'
  );

  if (known(viewer.smoking) && known(other.smoking)) {
    add(
      'smoking',
      viewer.smoking === other.smoking ? 1 : 0,
      viewer.smoking === 'smoker' ? 'Both smoke' : 'Both are non-smokers',
      'Different smoking habits'
    );
  }

  if (known(viewer.drinking) && known(other.drinking)) {
    add(
      'drinking',
      scaleFactor(DRINKING_ORDER, viewer.drinking, other.drinking),
      'Similar drinking habits',
      'Different drinking habits'
    );
  }

  if (viewer.visitors && other.visitors) {
    add(
      'visitors',
      scaleFactor(VISITORS_ORDER, viewer.visitors, other.visitors),
      'Similar views on visitors',
      'Different expectations about visitors'
    );
  }

  if (viewer.pets && other.pets) {
    add(
      'pets',
      petsFactor(viewer.pets, other.pets),
      'Pet preferences fit',
      'Pet preferences clash'
    );
  }

  return {
    eligible,
    // Location, budget, move-in, sleep, cleanliness, noise and social are required
    // profile fields, so `possible` is never below 85 and the percentage is never
    // built on too little information.
    score: Math.round((earned / possible) * 100),
    reasons,
    differences,
    breakdown,
    shared_interests: shared,
  };
}
