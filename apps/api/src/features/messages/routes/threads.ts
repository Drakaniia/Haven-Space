import type { Hono } from 'hono';

import type { Env } from '../../../env';
import { requireD1 } from '../../../lib/d1';
import { HttpError, jsonResponse } from '../../../lib/http';
import { readJsonObject } from '../../../lib/validation';
import {
  findInquiryProperty,
  findMessageUser,
  landlordHasBoarderLink,
  listPropertyTitles,
} from '../repositories/message-context';
import { findActiveThreadBlock } from '../repositories/message-moderation';
import {
  countRecentBoarderThreads,
  findMessageThreadById,
  findMessageThreadByPair,
  insertMessageThread,
  restoreThreadForSide,
  setThreadOriginProperty,
} from '../repositories/messages';
import { listAttachmentsForMessages, listThreadMessages } from '../repositories/thread-messages';
import {
  countUnreadMessagesForUser,
  listMessageThreadsForUser,
} from '../repositories/thread-summaries';
import {
  MAX_DAILY_THREADS,
  MESSAGES_PER_PAGE,
  positiveInt,
  requireMessagingUser,
  requireParticipant,
  sideForUser,
  threadPayload,
} from './shared';

export function registerThreadRoutes(routes: Hono<{ Bindings: Env }>) {
  /** `GET /api/messages/unread-count` — the nav badge (R9). */
  routes.get('/api/messages/unread-count', async c => {
    const db = requireD1(c.env);
    const user = await requireMessagingUser(c);

    return jsonResponse({
      data: {
        unread_count: await countUnreadMessagesForUser(db, { userId: user.user_id }),
      },
    });
  });

  /** `GET /api/messages/threads` — the caller's inbox (R2). */
  routes.get('/api/messages/threads', async c => {
    const db = requireD1(c.env);
    const user = await requireMessagingUser(c);
    const threads = await listMessageThreadsForUser(db, { userId: user.user_id });

    return jsonResponse({
      data: threads,
      unread_count: threads.reduce((total, thread) => total + thread.unread_count, 0),
    });
  });

  /**
   * `POST /api/messages/threads` — open (or return) the pair thread (R1/D25).
   *
   * Boarder-initiated threads carry the listing that prompted the inquiry and are
   * capped at 5 new ones per 24h (D13); landlord-initiated threads need an existing
   * application link to that boarder and consume no boarder allowance.
   */
  routes.post('/api/messages/threads', async c => {
    const db = requireD1(c.env);
    const user = await requireMessagingUser(c);
    const body = await readJsonObject(c.req.raw);
    const propertyId = positiveInt(body.property_id);
    let property: { id: number; title: string; landlord_id: number } | null = null;

    if (propertyId) {
      property = await findInquiryProperty(db, propertyId);

      if (!property) {
        throw new HttpError(404, 'Listing not found', { code: 'property_not_found' });
      }
    }

    // A boarder reaching the inbox from a listing CTA (`?compose=<propertyId>`)
    // names no landlord, so the listing itself identifies the counterpart.
    const counterpartId =
      positiveInt(body.counterpart_id) ??
      (user.role === 'boarder' ? property?.landlord_id ?? null : null);

    if (!counterpartId) {
      throw new HttpError(400, 'counterpart_id is required', { code: 'missing_counterpart' });
    }

    if (counterpartId === user.user_id) {
      throw new HttpError(400, 'You cannot message yourself', { code: 'self_thread' });
    }

    const counterpart = await findMessageUser(db, counterpartId);
    const expectedRole = user.role === 'landlord' ? 'boarder' : 'landlord';

    if (!counterpart || counterpart.role !== expectedRole) {
      throw new HttpError(404, 'That account cannot be messaged', {
        code: 'counterpart_not_found',
      });
    }

    const landlordId = user.role === 'landlord' ? user.user_id : counterpartId;
    const boarderId = user.role === 'landlord' ? counterpartId : user.user_id;

    if (property && property.landlord_id !== landlordId) {
      throw new HttpError(400, 'That listing belongs to another landlord', {
        code: 'property_landlord_mismatch',
      });
    }

    const existing = await findMessageThreadByPair(db, landlordId, boarderId);

    if (existing) {
      // The first listing that started the conversation stays the thread's origin (D21).
      if (property && !existing.property_id) {
        await setThreadOriginProperty(db, existing.id, property.id);
      }

      // Opening a conversation the caller had deleted restores it for their side only (R11).
      await restoreThreadForSide(db, {
        threadId: existing.id,
        side: sideForUser(existing, user.user_id) ?? 'boarder',
      });

      return jsonResponse({
        data: { thread: await threadPayload(db, { thread: existing, userId: user.user_id }) },
      });
    }

    if (user.role === 'boarder') {
      const recent = await countRecentBoarderThreads(db, user.user_id);

      if (recent >= MAX_DAILY_THREADS) {
        throw new HttpError(
          429,
          `You have started ${MAX_DAILY_THREADS} conversations today. Try again tomorrow.`,
          { code: 'inquiry_limit_reached' }
        );
      }
    } else if (!(await landlordHasBoarderLink(db, landlordId, boarderId))) {
      throw new HttpError(403, 'You can only message boarders linked to your properties', {
        code: 'boarder_not_linked',
      });
    }

    const threadId = await insertMessageThread(db, {
      landlordId,
      boarderId,
      propertyId: property?.id ?? null,
      createdBy: user.user_id,
    });
    const thread = await findMessageThreadById(db, threadId);

    if (!thread) {
      throw new HttpError(500, 'Conversation could not be created');
    }

    return jsonResponse(
      { data: { thread: await threadPayload(db, { thread, userId: user.user_id }) } },
      201
    );
  });

  /** `GET /api/messages/threads/:id` — header context plus a 50-message page (D24). */
  routes.get('/api/messages/threads/:id', async c => {
    const db = requireD1(c.env);
    const user = await requireMessagingUser(c);
    const threadId = positiveInt(c.req.param('id'));

    if (!threadId) {
      throw new HttpError(404, 'Conversation not found', { code: 'thread_not_found' });
    }

    const { thread, side } = await requireParticipant(db, threadId, user.user_id);
    const beforeId = positiveInt(c.req.query('before'));
    const rows = await listThreadMessages(db, {
      threadId,
      beforeId: beforeId ?? undefined,
      limit: MESSAGES_PER_PAGE,
    });
    const attachments = await listAttachmentsForMessages(
      db,
      rows.map(row => row.id)
    );
    const block = await findActiveThreadBlock(db, threadId);
    // Chip labels for the origin listing and any listing a message references (R15).
    const propertyIds = [
      ...new Set(
        [thread.property_id, ...rows.map(row => row.property_id)].filter(
          (id): id is number => typeof id === 'number'
        )
      ),
    ];
    const properties = Object.fromEntries(
      (await listPropertyTitles(db, propertyIds)).map(property => [property.id, property.title])
    );

    return jsonResponse({
      data: {
        thread: await threadPayload(db, { thread, userId: user.user_id }),
        side,
        messages: rows.map(row => ({
          id: row.id,
          sender_id: row.sender_id,
          body: row.body,
          property_id: row.property_id,
          read_at: row.read_at,
          created_at: row.created_at,
          attachments: attachments
            .filter(attachment => attachment.message_id === row.id)
            .map(attachment => ({ url: attachment.file_url, key: attachment.file_key })),
        })),
        has_more: rows.length === MESSAGES_PER_PAGE,
        next_before: rows.length > 0 ? rows[0].id : null,
        blocked_by: block ? (block.blocked_by === user.user_id ? 'you' : 'them') : null,
        properties,
      },
    });
  });
}
