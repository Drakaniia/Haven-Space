import { Hono } from 'hono';
import type { AiRoomMatches } from '@haven-space/contracts/ai';

import type { Env } from '../../../env';
import { authenticateUser } from '../../../lib/auth';
import type { AuthenticatedUser } from '../../../lib/auth';
import { requireDb } from '../../../lib/db';
import { HttpError, jsonResponse } from '../../../lib/http';
import {
  aiUsageCookieValue,
  GUEST_MAX_RESPONSES,
  phDate,
  readAiUsage,
  USER_DAILY_MAX_RESPONSES,
} from './ai-usage';
import {
  buildFallbackResponse,
  geminiChatCompletion,
  isRegionBlocked,
  streamGeminiChat,
  type ChatMessage,
} from './gemini';
import { listListingPlaces } from '../../listings/repositories/locations';
import { fetchRoomContext, formatRoomContext, type RoomListing } from './room-context';
import { findRoomMatches, formatMatchContext } from './room-matches';
import { parseRoomQuery } from './room-query';

const aiRoutes = new Hono<{ Bindings: Env }>();

const MAX_HISTORY_MESSAGES = 10;

const SYSTEM_PROMPT = `You are Haven AI, the friendly and knowledgeable assistant for Haven Space, a boarding house platform in the Philippines connecting boarders with verified landlords.
Help users find rooms, understand payments, maintenance requests, applications, and tenancy.
Keep answers concise and practical. If real listings were provided, use them to answer accurately; otherwise, if you do not know something specific about a listing or account, be honest and point the user to the relevant page in the app (Find a Room, Payments, Maintenance, or their landlord).`;

aiRoutes.post('/api/ai/chat', async c => {
  const apiKey = c.env.GEMINI_API_KEY;
  if (!apiKey) {
    return jsonResponse(
      { success: false, error: 'AI assistant is not configured', code: 'AI_NOT_CONFIGURED' },
      200
    );
  }

  let body: { message?: unknown; history?: unknown; stream?: unknown };
  try {
    body = await c.req.json();
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) {
    throw new HttpError(400, 'Message is required');
  }

  // --- Response limits ---------------------------------------------------
  // Guests get one free response per browser; authenticated boarders and
  // landlords get a daily cap (10, reset at midnight Philippine Time); admins
  // are unlimited. The cookie is only written after a successful AI response,
  // so failed/errored attempts do not consume the allowance (refund on
  // failure). Enforcement is skipped entirely if JWT_SECRET is missing.
  let usageCookie: string | null = null;

  if (c.env.JWT_SECRET) {
    let authUser: AuthenticatedUser | null = null;
    try {
      authUser = await authenticateUser(requireDb(c.env), c.req.raw, c.env.JWT_SECRET);
    } catch {
      // Missing/invalid token (or DB/auth failure) — fall back to guest rules
    }

    const usage = await readAiUsage(c);

    if (authUser && authUser.role === 'admin') {
      // Admins are exempt from response limits.
    } else if (authUser) {
      const today = phDate();
      const current =
        usage &&
        usage.kind === 'user' &&
        Number(usage.user_id) === authUser.user_id &&
        usage.date === today
          ? Math.max(0, usage.count ?? 0)
          : 0;

      if (current >= USER_DAILY_MAX_RESPONSES) {
        return jsonResponse(
          {
            success: false,
            error: `You've reached today's limit of ${USER_DAILY_MAX_RESPONSES} Haven AI questions. Come back tomorrow.`,
            code: 'AI_LIMIT_REACHED',
            limit: { scope: 'user', max: USER_DAILY_MAX_RESPONSES },
          },
          429
        );
      }

      usageCookie = await aiUsageCookieValue(c, {
        kind: 'user',
        user_id: authUser.user_id,
        date: today,
        count: current + 1,
      });
    } else if (usage && usage.kind === 'guest') {
      return jsonResponse(
        {
          success: false,
          error:
            "You've used your one free Haven AI question. Log in or sign up for unlimited chat.",
          code: 'AI_LIMIT_REACHED',
          limit: { scope: 'guest', max: GUEST_MAX_RESPONSES },
        },
        429
      );
    } else {
      usageCookie = await aiUsageCookieValue(c, { kind: 'guest', count: 1 });
    }
  }

  // A room question (price, place, amenity or sort words) is matched against real listings, which
  // become both the model's context and the preview cards; anything else gets the cheapest few.
  let listings: RoomListing[] = [];
  let matches: AiRoomMatches | null = null;
  try {
    const db = requireDb(c.env);
    const roomQuery = parseRoomQuery(message, await listListingPlaces(db));
    if (roomQuery) matches = await findRoomMatches(db, roomQuery);
    listings = matches ? matches.properties : await fetchRoomContext(db);
  } catch {
    // DB unavailable — fall back to plain chat
  }

  const messages: ChatMessage[] = [{ role: 'system', content: SYSTEM_PROMPT }];

  if (matches) {
    messages.push({ role: 'system', content: formatMatchContext(matches) });
  } else if (listings.length > 0) {
    messages.push({ role: 'system', content: formatRoomContext(listings) });
  }

  if (Array.isArray(body.history)) {
    const recent = body.history.slice(-MAX_HISTORY_MESSAGES);
    for (const item of recent) {
      if (!item || typeof item !== 'object') continue;
      const { role, content } = item as ChatMessage;
      if (
        (role === 'user' || role === 'assistant') &&
        typeof content === 'string' &&
        content.trim()
      ) {
        messages.push({ role, content: content.trim() });
      }
    }
  }

  messages.push({ role: 'user', content: message });

  const doneFrame = { property_count: listings.length, ...(matches ? { matches } : {}) };
  const fallbackMessage = buildFallbackResponse(message, listings);

  if (body.stream === true) {
    return streamGeminiChat(apiKey, messages, doneFrame, usageCookie, fallbackMessage);
  }

  try {
    const response = await geminiChatCompletion(apiKey, messages);
    const result = jsonResponse({
      success: true,
      response,
      ...doneFrame,
    });
    if (usageCookie) {
      result.headers.append('Set-Cookie', usageCookie);
    }
    return result;
  } catch (error) {
    if (error instanceof HttpError && isRegionBlocked(String(error.details ?? error.message))) {
      const result = jsonResponse({
        success: true,
        response: fallbackMessage,
        ...doneFrame,
      });
      if (usageCookie) result.headers.append('Set-Cookie', usageCookie);
      return result;
    }
    throw error;
  }
});

export default aiRoutes;
