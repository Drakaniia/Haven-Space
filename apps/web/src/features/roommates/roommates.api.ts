import { getApiBaseUrl } from '../../shared/api/config';
import { apiFetch, jsonOptions } from '../../shared/api/http';

/** Roommate Finder client (issues #101, #112). Shapes mirror `apps/api/src/routes/roommates`. */

type Ok<T> = { data: T };

export type Gender = 'male' | 'female' | 'other';
export type OccupationType = 'student' | 'working' | 'other';
export type SleepSchedule = 'early' | 'night' | 'flexible';
export type Cleanliness = 'very' | 'moderate' | 'flexible';
export type Smoking = 'smoker' | 'non_smoker' | 'prefer_not_to_say';
export type Environment = 'quiet' | 'moderate' | 'flexible';
export type Social = 'introverted' | 'balanced' | 'outgoing';
export type RoomTypePreference = 'private' | 'shared' | 'dorm' | 'any';
export type RoommateGenderPreference = 'male' | 'female' | 'any';
export type Availability =
  | 'looking_for_room'
  | 'looking_for_roommate'
  | 'currently_boarding'
  | 'open_to_relocation'
  | 'not_looking';
export type Drinking = 'never' | 'occasionally' | 'frequently' | 'prefer_not_to_say';
export type Visitors = 'rarely' | 'sometimes' | 'frequently';
export type Pets = 'likes_pets' | 'dislikes_pets' | 'has_pets' | 'no_preference';
export type Cooking = 'frequently' | 'sometimes' | 'rarely';

export interface RoommateProfileInput {
  display_name: string;
  birth_date: string;
  gender: Gender;
  occupation_type: OccupationType;
  school_or_workplace: string;
  show_photo: boolean;
  preferred_city: string;
  budget_min: number;
  budget_max: number;
  preferred_roommate_gender: RoommateGenderPreference;
  move_in_date: string;
  preferred_room_type: RoomTypePreference;
  max_roommates: number;
  sleep_schedule: SleepSchedule;
  cleanliness: Cleanliness;
  smoking: Smoking;
  smoking_strict: boolean;
  environment: Environment;
  social: Social;
  other_habits: string;
  about_me: string;
  is_discoverable: boolean;
  availability_status: Availability;
  show_age: boolean;
  show_gender: boolean;
  /** `null` = not shared. */
  drinking: Drinking | null;
  visitors: Visitors | null;
  pets: Pets | null;
  cooking: Cooking | null;
  interests: string[];
  /** `null` = no preference. */
  preferred_sleep_schedule: SleepSchedule | null;
  preferred_cleanliness: Cleanliness | null;
  preferred_environment: Environment | null;
}

/** Flags may arrive as booleans or 0/1; read them with `Boolean()`. */
type Flag = boolean | number;

export interface OwnRoommateProfile
  extends Omit<
    RoommateProfileInput,
    'show_photo' | 'smoking_strict' | 'is_discoverable' | 'show_age' | 'show_gender'
  > {
  user_id: number;
  show_photo: Flag;
  smoking_strict: Flag;
  is_discoverable: Flag;
  show_age: Flag;
  show_gender: Flag;
  is_active: Flag;
  hidden_at: string | null;
  avatar_url: string | null;
  age: number;
}

export interface ProfileDefaults {
  display_name: string;
  photo_url: string | null;
  occupation: string;
  move_in_date: string | null;
  about_me: string;
}

export interface RoommateLink {
  id: number;
  status: 'pending' | 'accepted';
  direction: 'outgoing' | 'incoming';
}

/** Hidden age and gender come back as `null` (issue #112 §9). */
export interface RoommateCard {
  user_id: number;
  display_name: string;
  age: number | null;
  gender: Gender | null;
  occupation_type: OccupationType;
  school_or_workplace: string;
  availability_status: Availability;
  photo_url: string | null;
  preferred_city: string;
  budget_min: number;
  budget_max: number;
  move_in_date: string;
  sleep_schedule: SleepSchedule;
  cleanliness: Cleanliness;
  smoking: Smoking;
  environment: Environment;
  social: Social;
  interests: string[];
  about_excerpt: string;
  compatibility: number;
  reasons: string[];
  differences: string[];
  link: RoommateLink | null;
  saved: boolean;
}

export interface MatchCriterion {
  key: string;
  label: string;
  factor: number;
  verdict: string;
}

export interface RoommateDetail extends RoommateCard {
  preferred_roommate_gender: RoommateGenderPreference;
  preferred_room_type: RoomTypePreference;
  max_roommates: number;
  other_habits: string;
  about_me: string;
  drinking: Drinking | null;
  visitors: Visitors | null;
  pets: Pets | null;
  cooking: Cooking | null;
  preferred_sleep_schedule: SleepSchedule | null;
  preferred_cleanliness: Cleanliness | null;
  preferred_environment: Environment | null;
  smoking_strict: boolean;
  breakdown: MatchCriterion[];
  shared_interests: string[];
}

export interface RoommateRequest {
  id: number;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
  direction: 'outgoing' | 'incoming';
  message: string;
  created_at: string;
  responded_at: string | null;
  ended_at: string | null;
  thread_id: number | null;
  counterpart: {
    user_id: number;
    display_name: string;
    photo_url: string | null;
    preferred_city: string | null;
    occupation_type: OccupationType | null;
  };
}

export interface PairRoom {
  room_id: number;
  room_title: string | null;
  room_number: string | null;
  room_type: string | null;
  price: number;
  capacity: number;
  occupied: number;
  property_id: number;
  property_title: string;
  city: string | null;
  cover_photo: string | null;
  free_slots: number;
  within_both_budgets: boolean;
}

export interface RoomProposal extends Omit<PairRoom, 'free_slots' | 'within_both_budgets'> {
  id: number;
  connection_id: number;
  proposed_by: number;
  proposed_by_me: boolean;
  message: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  responded_at: string | null;
  created_at: string;
}

export interface RoommateBlock {
  blocked_id: number;
  display_name: string;
  created_at: string;
}

export type ReportReason = 'fake_profile' | 'harassment' | 'inappropriate' | 'scam' | 'other';

export interface RoommateReport {
  id: number;
  reporter_id: number;
  reported_id: number;
  reason: ReportReason;
  details: string;
  status: 'open' | 'dismissed' | 'actioned';
  resolved_at: string | null;
  created_at: string;
  reporter_name: string;
  reported_name: string;
  reported_display_name: string | null;
  reported_hidden_at: string | null;
}

export interface DiscoverQuery {
  city?: string;
  budget_min?: string;
  budget_max?: string;
  gender?: string;
  occupation?: string;
  move_in_before?: string;
  sleep?: string;
  cleanliness?: string;
  environment?: string;
  social?: string;
  smoking?: string;
  sort?: string;
  /** '1' = only profiles the viewer saved. */
  saved?: string;
}

const base = () => getApiBaseUrl();
const get = <T>(token: string, path: string) => apiFetch<T>(base(), path, jsonOptions(token));
const send = <T>(token: string, path: string, method: string, body?: unknown) =>
  apiFetch<T>(
    base(),
    path,
    jsonOptions(token, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  );

export const getMyRoommateProfile = (token: string) =>
  get<Ok<OwnRoommateProfile | null> & { defaults: ProfileDefaults }>(
    token,
    '/api/roommates/profile'
  );

export const saveRoommateProfile = (token: string, input: RoommateProfileInput) =>
  send<Ok<OwnRoommateProfile>>(token, '/api/roommates/profile', 'PUT', input);

export const setRoommateProfileStatus = (
  token: string,
  flags: { is_active?: boolean; is_discoverable?: boolean }
) => send<Ok<OwnRoommateProfile>>(token, '/api/roommates/profile/status', 'PATCH', flags);

export function discoverRoommates(token: string, query: DiscoverQuery) {
  const params = new URLSearchParams(
    Object.entries(query).filter((entry): entry is [string, string] => Boolean(entry[1]))
  );
  const qs = params.toString();
  return get<Ok<RoommateCard[]>>(token, `/api/roommates/discover${qs ? `?${qs}` : ''}`);
}

export const setRoommateSaved = (token: string, userId: number, saved: boolean) =>
  send<Ok<{ user_id: number; saved: boolean }>>(
    token,
    `/api/roommates/saved/${userId}`,
    saved ? 'PUT' : 'DELETE'
  );

export const getRoommateProfile = (token: string, userId: number) =>
  get<Ok<RoommateDetail>>(token, `/api/roommates/profiles/${userId}`);

export const listRoommateRequests = (token: string) =>
  get<Ok<RoommateRequest[]>>(token, '/api/roommates/requests');

export const sendRoommateRequest = (token: string, receiverId: number, message: string) =>
  send<Ok<{ id: number }>>(token, '/api/roommates/requests', 'POST', {
    receiver_id: receiverId,
    message,
  });

export const respondRoommateRequest = (
  token: string,
  id: number,
  action: 'accept' | 'reject' | 'cancel'
) => send<Ok<unknown>>(token, `/api/roommates/requests/${id}/${action}`, 'POST');

export const listRoommateConnections = (token: string) =>
  get<Ok<RoommateRequest[]>>(token, '/api/roommates/connections');

export const disconnectRoommate = (token: string, connectionId: number) =>
  send<Ok<unknown>>(token, `/api/roommates/connections/${connectionId}`, 'DELETE');

export const openRoommateThread = (token: string, connectionId: number) =>
  send<Ok<{ thread_id: number }>>(
    token,
    `/api/roommates/connections/${connectionId}/thread`,
    'POST'
  );

export const listPairRooms = (token: string, connectionId: number, city = '') =>
  get<Ok<PairRoom[]>>(
    token,
    `/api/roommates/connections/${connectionId}/rooms${
      city ? `?city=${encodeURIComponent(city)}` : ''
    }`
  );

export const listRoomProposals = (token: string, connectionId: number) =>
  get<Ok<RoomProposal[]>>(token, `/api/roommates/connections/${connectionId}/proposals`);

export const proposeRoom = (token: string, connectionId: number, roomId: number, message: string) =>
  send<Ok<{ id: number }>>(token, `/api/roommates/connections/${connectionId}/proposals`, 'POST', {
    room_id: roomId,
    message,
  });

export const respondRoomProposal = (
  token: string,
  id: number,
  action: 'accept' | 'decline' | 'cancel'
) => send<Ok<unknown>>(token, `/api/roommates/proposals/${id}/${action}`, 'POST');

export const listRoommateBlocks = (token: string) =>
  get<Ok<RoommateBlock[]>>(token, '/api/roommates/blocks');

export const blockRoommate = (token: string, userId: number) =>
  send<Ok<unknown>>(token, '/api/roommates/blocks', 'POST', { user_id: userId });

export const unblockRoommate = (token: string, userId: number) =>
  send<Ok<unknown>>(token, `/api/roommates/blocks/${userId}`, 'DELETE');

export const reportRoommate = (
  token: string,
  userId: number,
  reason: ReportReason,
  details: string
) =>
  send<Ok<unknown>>(token, '/api/roommates/reports', 'POST', { user_id: userId, reason, details });

export const GENDER_LABEL: Record<Gender, string> = {
  male: 'Male',
  female: 'Female',
  other: 'Other',
};
export const ROOMMATE_GENDER_LABEL: Record<RoommateGenderPreference, string> = {
  male: 'Male only',
  female: 'Female only',
  any: 'No preference',
};
export const OCCUPATION_LABEL: Record<OccupationType, string> = {
  student: 'Student',
  working: 'Working',
  other: 'Other',
};
export const SLEEP_LABEL: Record<SleepSchedule, string> = {
  early: 'Early sleeper',
  night: 'Night owl',
  flexible: 'Flexible',
};
export const CLEANLINESS_LABEL: Record<Cleanliness, string> = {
  very: 'Very organized',
  moderate: 'Moderately organized',
  flexible: 'Flexible',
};
export const SMOKING_LABEL: Record<Smoking, string> = {
  smoker: 'Smoker',
  non_smoker: 'Non-smoker',
  prefer_not_to_say: 'Prefer not to say',
};
export const ENVIRONMENT_LABEL: Record<Environment, string> = {
  quiet: 'Quiet',
  moderate: 'Moderate noise',
  flexible: 'Flexible',
};
export const SOCIAL_LABEL: Record<Social, string> = {
  introverted: 'Introverted',
  balanced: 'Balanced',
  outgoing: 'Outgoing',
};
export const AVAILABILITY_LABEL: Record<Availability, string> = {
  looking_for_room: 'Looking for a room',
  looking_for_roommate: 'Looking for a roommate',
  currently_boarding: 'Currently boarding',
  open_to_relocation: 'Open to relocation',
  not_looking: 'Not looking',
};
export const DRINKING_LABEL: Record<Drinking, string> = {
  never: 'Never drinks',
  occasionally: 'Drinks occasionally',
  frequently: 'Drinks frequently',
  prefer_not_to_say: 'Prefer not to say',
};
export const VISITORS_LABEL: Record<Visitors, string> = {
  rarely: 'Rarely has visitors',
  sometimes: 'Sometimes has visitors',
  frequently: 'Often has visitors',
};
export const PETS_LABEL: Record<Pets, string> = {
  likes_pets: 'Likes pets',
  dislikes_pets: "Doesn't like pets",
  has_pets: 'Has pets',
  no_preference: 'No pet preference',
};
export const COOKING_LABEL: Record<Cooking, string> = {
  frequently: 'Cooks often',
  sometimes: 'Cooks sometimes',
  rarely: 'Rarely cooks',
};
export const SUGGESTED_INTERESTS = [
  'Gaming',
  'Sports',
  'Music',
  'Traveling',
  'Cooking',
  'Reading',
  'Fitness',
  'Watching Movies',
  'Outdoor Activities',
  'Technology',
  'Photography',
  'Art and Design',
  'Studying',
  'Social Activities',
] as const;
export const ROOM_TYPE_LABEL: Record<RoomTypePreference, string> = {
  private: 'Private room',
  shared: 'Shared room',
  dorm: 'Dorm / bedspace',
  any: 'Any room type',
};
export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  fake_profile: 'Fake profile',
  harassment: 'Harassment',
  inappropriate: 'Inappropriate content',
  scam: 'Scam or fraud',
  other: 'Other',
};

/** Score band for the compatibility pill, so the number reads at a glance. */
export function compatibilityBand(score: number): { label: string; tone: string } {
  if (score >= 80) return { label: 'Great match', tone: 'bg-mint text-primary' };
  if (score >= 60) return { label: 'Good match', tone: 'bg-info-tint text-info-ink' };
  return { label: 'Some differences', tone: 'bg-warning-tint text-warning-ink' };
}

// Admin moderation (issue #101 §10).
export const listRoommateReports = (token: string, status: 'open' | 'resolved') =>
  get<Ok<RoommateReport[]>>(token, `/api/admin/roommate-reports?status=${status}`);

export const resolveRoommateReport = (token: string, id: number, action: 'dismiss' | 'hide') =>
  send<Ok<unknown>>(token, `/api/admin/roommate-reports/${id}/resolve`, 'POST', { action });

export const unhideRoommateProfile = (token: string, userId: number) =>
  send<Ok<unknown>>(token, `/api/admin/roommate-profiles/${userId}/unhide`, 'POST');
