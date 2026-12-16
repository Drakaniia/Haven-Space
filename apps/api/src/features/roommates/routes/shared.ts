import type { Context } from 'hono';

import type { Database } from '../../../db';
import type { Env } from '../../../env';
import { authorizeUser, type AuthenticatedUser } from '../../../lib/auth';
import { requireDb } from '../../../lib/db';
import { HttpError } from '../../../lib/http';
import type { MatchResult } from '../roommate-match';
import type { JsonRecord } from '../../../lib/validation';
import {
  findRoommateProfile,
  type RoommateProfileInput,
  type RoommateProfileRow,
  type RoommateRequestRow,
} from '../repositories';

export type RoommateContext = Context<{ Bindings: Env }>;

/** Roommate Finder is boarder-only (issue #101 §2); landlords and admins get 403. */
export async function requireBoarder(c: RoommateContext): Promise<AuthenticatedUser> {
  return await authorizeUser(requireDb(c.env), c.req.raw, ['boarder'], c.env.JWT_SECRET);
}

/** The caller's own active, unhidden profile, needed to match or send anything. */
export async function requireOwnProfile(db: Database, userId: number): Promise<RoommateProfileRow> {
  const profile = await findRoommateProfile(db, userId);

  if (!profile) {
    throw new HttpError(409, 'Create your roommate profile first', { code: 'profile_required' });
  }

  if (profile.hidden_at) {
    throw new HttpError(403, 'Your roommate profile is hidden after a report review', {
      code: 'profile_hidden',
    });
  }

  if (!profile.is_active) {
    throw new HttpError(409, 'Reactivate your roommate profile first', {
      code: 'profile_inactive',
    });
  }

  return profile;
}

export function routeId(value: string | undefined): number | null {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function requireRouteId(value: string | undefined): number {
  const id = routeId(value);

  if (!id) {
    throw new HttpError(404, 'Not found');
  }

  return id;
}

function badField(field: string, message: string): HttpError {
  return new HttpError(422, message, { code: 'invalid_field', details: { field } });
}

function text(body: JsonRecord, field: string, max: number, required: boolean): string {
  const value = typeof body[field] === 'string' ? (body[field] as string).trim() : '';

  if (required && !value) {
    throw badField(field, `${field.replace(/_/g, ' ')} is required`);
  }

  if (value.length > max) {
    throw badField(field, `${field.replace(/_/g, ' ')} must be at most ${max} characters`);
  }

  return value;
}

function choice<T extends string>(body: JsonRecord, field: string, options: readonly T[]): T {
  const value = body[field];

  if (typeof value !== 'string' || !options.includes(value as T)) {
    throw badField(field, `${field.replace(/_/g, ' ')} must be one of: ${options.join(', ')}`);
  }

  return value as T;
}

function wholeNumber(body: JsonRecord, field: string, min: number, max: number): number {
  const value = Number(body[field]);

  if (!Number.isInteger(value) || value < min || value > max) {
    throw badField(
      field,
      `${field.replace(/_/g, ' ')} must be a whole number from ${min} to ${max}`
    );
  }

  return value;
}

function flag(body: JsonRecord, field: string, fallback: boolean): boolean {
  return typeof body[field] === 'boolean' ? body[field] : fallback;
}

/** A nullable choice: missing, null or '' means "not shared" / "no preference". */
function optionalChoice<T extends string>(
  body: JsonRecord,
  field: string,
  options: readonly T[]
): T | null {
  const value = body[field];
  return value === undefined || value === null || value === ''
    ? null
    : choice(body, field, options);
}

export const MAX_INTERESTS = 20;
const MAX_INTEREST_LENGTH = 30;

/** Trimmed, de-duplicated (case-insensitive) list of short interest tags. */
function interests(body: JsonRecord): string[] {
  const value = body.interests ?? [];

  if (!Array.isArray(value)) {
    throw badField('interests', 'interests must be a list');
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const entry of value) {
    const tag = typeof entry === 'string' ? entry.trim().replace(/\s+/g, ' ') : '';

    if (!tag || tag.length > MAX_INTEREST_LENGTH) {
      throw badField('interests', `each interest must be 1 to ${MAX_INTEREST_LENGTH} characters`);
    }

    if (!seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      result.push(tag);
    }
  }

  if (result.length > MAX_INTERESTS) {
    throw badField('interests', `choose at most ${MAX_INTERESTS} interests`);
  }

  return result;
}

const SLEEP = ['early', 'night', 'flexible'] as const;
const CLEANLINESS = ['very', 'moderate', 'flexible'] as const;
const ENVIRONMENT = ['quiet', 'moderate', 'flexible'] as const;
export const AVAILABILITY = [
  'looking_for_room',
  'looking_for_roommate',
  'currently_boarding',
  'open_to_relocation',
  'not_looking',
] as const;

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/** Whole years between a `YYYY-MM-DD` birth date and today (UTC). */
export function ageFrom(birthDate: string, now: Date = new Date()): number {
  const [year, month, day] = birthDate.split('-').map(Number);
  let age = now.getUTCFullYear() - year;

  if (
    now.getUTCMonth() + 1 < month ||
    (now.getUTCMonth() + 1 === month && now.getUTCDate() < day)
  ) {
    age -= 1;
  }

  return age;
}

const MAX_BUDGET = 1_000_000;

/** Server-side validation for the whole profile form (issues #101 §10, #112). */
export function parseProfileInput(body: JsonRecord, now: Date = new Date()): RoommateProfileInput {
  const birthDate = text(body, 'birth_date', 10, true);

  if (!isIsoDate(birthDate)) {
    throw badField('birth_date', 'birth date must be a valid YYYY-MM-DD date');
  }

  const age = ageFrom(birthDate, now);

  if (age < 18) {
    throw badField('birth_date', 'You must be at least 18 to use Roommate Finder');
  }

  if (age > 100) {
    throw badField('birth_date', 'birth date is not valid');
  }

  const moveInDate = text(body, 'move_in_date', 10, true);

  if (!isIsoDate(moveInDate)) {
    throw badField('move_in_date', 'move-in date must be a valid YYYY-MM-DD date');
  }

  const budgetMin = wholeNumber(body, 'budget_min', 0, MAX_BUDGET);
  const budgetMax = wholeNumber(body, 'budget_max', 0, MAX_BUDGET);

  if (budgetMax < budgetMin) {
    throw badField('budget_max', 'maximum budget must not be below the minimum');
  }

  return {
    display_name: text(body, 'display_name', 60, true),
    birth_date: birthDate,
    gender: choice(body, 'gender', ['male', 'female', 'other'] as const),
    occupation_type: choice(body, 'occupation_type', ['student', 'working', 'other'] as const),
    school_or_workplace: text(body, 'school_or_workplace', 120, false),
    show_photo: flag(body, 'show_photo', true),
    preferred_city: text(body, 'preferred_city', 80, true),
    budget_min: budgetMin,
    budget_max: budgetMax,
    preferred_roommate_gender: choice(body, 'preferred_roommate_gender', [
      'male',
      'female',
      'any',
    ] as const),
    move_in_date: moveInDate,
    preferred_room_type: choice(body, 'preferred_room_type', [
      'private',
      'shared',
      'dorm',
      'any',
    ] as const),
    max_roommates: wholeNumber(body, 'max_roommates', 1, 10),
    sleep_schedule: choice(body, 'sleep_schedule', SLEEP),
    cleanliness: choice(body, 'cleanliness', CLEANLINESS),
    smoking: choice(body, 'smoking', ['smoker', 'non_smoker', 'prefer_not_to_say'] as const),
    smoking_strict: flag(body, 'smoking_strict', false),
    environment: choice(body, 'environment', ENVIRONMENT),
    social: choice(body, 'social', ['introverted', 'balanced', 'outgoing'] as const),
    other_habits: text(body, 'other_habits', 500, false),
    about_me: text(body, 'about_me', 1000, false),
    is_discoverable: flag(body, 'is_discoverable', true),
    availability_status:
      body.availability_status === undefined
        ? 'looking_for_roommate'
        : choice(body, 'availability_status', AVAILABILITY),
    show_age: flag(body, 'show_age', true),
    show_gender: flag(body, 'show_gender', true),
    drinking: optionalChoice(body, 'drinking', [
      'never',
      'occasionally',
      'frequently',
      'prefer_not_to_say',
    ] as const),
    visitors: optionalChoice(body, 'visitors', ['rarely', 'sometimes', 'frequently'] as const),
    pets: optionalChoice(body, 'pets', [
      'likes_pets',
      'dislikes_pets',
      'has_pets',
      'no_preference',
    ] as const),
    cooking: optionalChoice(body, 'cooking', ['frequently', 'sometimes', 'rarely'] as const),
    interests: interests(body),
    preferred_sleep_schedule: optionalChoice(body, 'preferred_sleep_schedule', SLEEP),
    preferred_cleanliness: optionalChoice(body, 'preferred_cleanliness', CLEANLINESS),
    preferred_environment: optionalChoice(body, 'preferred_environment', ENVIRONMENT),
  };
}

export interface RoommateLink {
  id: number;
  status: 'pending' | 'accepted';
  direction: 'outgoing' | 'incoming';
}

export function linkFor(
  row: RoommateRequestRow | undefined,
  viewerId: number
): RoommateLink | null {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    status: row.status === 'accepted' ? 'accepted' : 'pending',
    direction: row.sender_id === viewerId ? 'outgoing' : 'incoming',
  };
}

const EXCERPT_LENGTH = 160;

function excerpt(value: string): string {
  const flat = value.trim().replace(/\s+/g, ' ');
  return flat.length > EXCERPT_LENGTH ? `${flat.slice(0, EXCERPT_LENGTH - 1).trimEnd()}…` : flat;
}

/**
 * What another boarder may see. Never includes email, phone, address or the
 * exact birth date (issue #101 §4/§10): age only. Age, gender and photo are
 * dropped here, not in the UI, when the owner hides them (issue #112 §9).
 */
export function publicProfile(
  profile: RoommateProfileRow,
  match: MatchResult,
  link: RoommateLink | null,
  full: boolean,
  saved: boolean
) {
  const card = {
    user_id: profile.user_id,
    display_name: profile.display_name,
    age: profile.show_age ? ageFrom(profile.birth_date) : null,
    gender: profile.show_gender ? profile.gender : null,
    occupation_type: profile.occupation_type,
    school_or_workplace: profile.school_or_workplace,
    availability_status: profile.availability_status,
    photo_url: profile.show_photo ? profile.avatar_url : null,
    preferred_city: profile.preferred_city,
    budget_min: profile.budget_min,
    budget_max: profile.budget_max,
    move_in_date: profile.move_in_date,
    sleep_schedule: profile.sleep_schedule,
    cleanliness: profile.cleanliness,
    smoking: profile.smoking,
    environment: profile.environment,
    social: profile.social,
    interests: profile.interests ?? [],
    about_excerpt: excerpt(profile.about_me),
    compatibility: match.score,
    reasons: match.reasons,
    differences: match.differences,
    link,
    saved,
  };

  if (!full) {
    return card;
  }

  return {
    ...card,
    school_or_workplace: profile.school_or_workplace,
    preferred_roommate_gender: profile.preferred_roommate_gender,
    preferred_room_type: profile.preferred_room_type,
    max_roommates: profile.max_roommates,
    other_habits: profile.other_habits,
    about_me: profile.about_me,
    drinking: profile.drinking ?? null,
    visitors: profile.visitors ?? null,
    pets: profile.pets ?? null,
    cooking: profile.cooking ?? null,
    preferred_sleep_schedule: profile.preferred_sleep_schedule ?? null,
    preferred_cleanliness: profile.preferred_cleanliness ?? null,
    preferred_environment: profile.preferred_environment ?? null,
    smoking_strict: Boolean(profile.smoking_strict),
    breakdown: match.breakdown,
    shared_interests: match.shared_interests,
  };
}
