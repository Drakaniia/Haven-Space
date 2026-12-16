import { type Context } from 'hono';

import type { Env } from '../../../env';
import { cookieValue, signJwt, verifyJwt } from '../../../lib/auth';

// Response limits. Guests get one free response per browser (tracked by a
// signed cookie that never expires); authenticated boarders/landlords get a
// daily cap that resets at midnight Philippine Time; admins are unlimited.
const AI_USAGE_COOKIE = 'ai_usage';
export const GUEST_MAX_RESPONSES = 1;
export const USER_DAILY_MAX_RESPONSES = 10;
const GUEST_COOKIE_SECONDS = 60 * 60 * 24 * 365 * 10;
const USER_COOKIE_SECONDS = 60 * 60 * 24 * 2;

interface AiUsageState {
  kind?: 'guest' | 'user';
  user_id?: number | string;
  date?: string;
  count?: number;
}

/**
 * Current calendar date in Philippine Time (Asia/Manila, UTC+8) as YYYY-MM-DD,
 * used to reset the authenticated daily chat cap at local midnight.
 */
export function phDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
}

/**
 * HttpOnly tracking cookie carrying a signed usage counter. Over https it must
 * be SameSite=None; Secure so the cross-origin web app can send it back (same
 * pattern as the Google OAuth state cookie); over plain http (local dev) it
 * stays Lax and omits Secure so browsers don't reject it.
 */
function aiUsageCookie(requestUrl: string, value: string, maxAgeSeconds: number): string {
  const secure = new URL(requestUrl).protocol === 'https:' ? '; Secure' : '';
  const sameSite = secure ? 'None' : 'Lax';

  return `${AI_USAGE_COOKIE}=${value}; Max-Age=${maxAgeSeconds}; Path=/; HttpOnly; SameSite=${sameSite}${secure}`;
}

/** Read and verify the signed ai_usage cookie; null when absent or invalid. */
export async function readAiUsage(c: Context<{ Bindings: Env }>): Promise<AiUsageState | null> {
  if (!c.env.JWT_SECRET) return null;

  const raw = cookieValue(c.req.raw, AI_USAGE_COOKIE);

  if (!raw) return null;

  const payload = await verifyJwt(raw, c.env.JWT_SECRET);

  if (!payload || (payload.kind !== 'guest' && payload.kind !== 'user')) return null;

  return {
    kind: payload.kind,
    user_id: payload.user_id,
    date: typeof payload.date === 'string' ? payload.date : undefined,
    count: typeof payload.count === 'number' ? payload.count : 0,
  };
}

/** Build the Set-Cookie value for a fresh/incremented usage state. */
export async function aiUsageCookieValue(
  c: Context<{ Bindings: Env }>,
  payload: Record<string, unknown>
): Promise<string> {
  const maxAgeSeconds = payload.kind === 'guest' ? GUEST_COOKIE_SECONDS : USER_COOKIE_SECONDS;
  const value = await signJwt(payload, c.env.JWT_SECRET!, maxAgeSeconds);

  return aiUsageCookie(c.req.url, value, maxAgeSeconds);
}
