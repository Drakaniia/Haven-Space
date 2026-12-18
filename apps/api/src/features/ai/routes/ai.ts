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
import { listListingPlaces } from '../../listings/repositories/locations';
import { fetchRoomContext, formatRoomContext, type RoomListing } from './room-context';
import { findRoomMatches } from './room-matches';
import { parseRoomQuery } from './room-query';

const aiRoutes = new Hono<{ Bindings: Env }>();

function buildAiResponse(userMessage: string, listings: RoomListing[]): string {
  if (listings.length > 0) {
    return `Here are matching listings I found:\n\n${formatRoomContext(
      listings
    )}\n\nYou asked: "${userMessage}" — you can view these listings on the Find a Room page. If you need help with payments, maintenance, or tenancy, let me know and I'll point you to the right place in the app.`;
  }
  return `You asked: "${userMessage}"\n\nTry browsing Find a Room for listings, or ask about payments, maintenance requests, or tenancy — I can guide you to the right page in the app.`;
}

function streamResponse(
  message: string,
  doneFrame: Record<string, unknown>,
  usageCookie: string | null
): Response {
  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  void (async () => {
    const chunkSize = 24;
    for (let i = 0; i < message.length; i += chunkSize) {
      const delta = message.slice(i, i + chunkSize);
      await writer.write(encoder.encode(`data: ${JSON.stringify({ delta })}\n\n`));
    }
    await writer.write(encoder.encode(`data: ${JSON.stringify({ ...doneFrame, done: true })}\n\n`));
    await writer.close().catch(() => {});
  })();
  const headers = new Headers({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  if (usageCookie) headers.append('Set-Cookie', usageCookie);
  return new Response(readable, { headers });
}

aiRoutes.post('/api/ai/chat', async c => {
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

  // TODO: Wire Cloudflare Workers AI (env.AI) here instead of returning the listing-only response.
  const doneFrame = { property_count: listings.length, ...(matches ? { matches } : {}) };
  const response = buildAiResponse(message, listings);

  if (body.stream === true) {
    return streamResponse(response, doneFrame, usageCookie);
  }

  const result = jsonResponse({
    success: true,
    response,
    ...doneFrame,
  });
  if (usageCookie) {
    result.headers.append('Set-Cookie', usageCookie);
  }
  return result;
});

export default aiRoutes;
