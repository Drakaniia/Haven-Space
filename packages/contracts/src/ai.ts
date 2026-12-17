import type { PublicProperty } from './listings';

/**
 * The Find a Room filters behind a Haven AI room answer. Also the `/find-a-room` URL search
 * params, so "See all" opens Find a Room with the same filters.
 */
export interface AiRoomSearch {
  search?: string;
  price_min?: number;
  price_max?: number;
  sort_by?: string;
  amenities?: string[];
}

/** Listings matched from a room question, shown as preview cards under the reply. */
export interface AiRoomMatches {
  /** `closest` when nothing met every criterion and some were relaxed. */
  type: 'exact' | 'closest';
  total: number;
  search: AiRoomSearch;
  properties: PublicProperty[];
}

export interface AiChatResponse {
  success: boolean;
  response?: string;
  property_count?: number;
  matches?: AiRoomMatches;
  error?: string;
  code?: string;
  limit?: { scope: 'guest' | 'user'; max: number };
}
