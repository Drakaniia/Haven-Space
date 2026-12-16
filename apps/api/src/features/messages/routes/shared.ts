import type { Context } from 'hono';

import type { Database } from '../../../db';
import type { Env } from '../../../env';
import { authorizeUser, type AuthenticatedUser } from '../../../lib/auth';
import { requireDb } from '../../../lib/db';
import { HttpError } from '../../../lib/http';
import { isJsonRecord } from '../../../lib/validation';
import {
  findMessageThreadById,
  type MessageSide,
  type MessageThreadRow,
} from '../repositories/messages';
import {
  listAttachmentsForMessages,
  type MessageAttachmentInput,
  type MessageRow,
} from '../repositories/thread-messages';
import { findMessageThreadSummary } from '../repositories/thread-summaries';

export const MAX_BODY_CHARS = 2000;
export const MAX_ATTACHMENTS = 4;
export const MESSAGES_PER_PAGE = 50;
export const IN_THREAD_RATE_LIMIT = 30;
export const MAX_DAILY_THREADS = 5;
export const MAX_REPORT_DETAILS = 500;
export const ATTACHMENT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const REPORT_REASONS = ['spam', 'harassment', 'off_platform_payment', 'other'];

export function positiveInt(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function requireMessagingUser(
  c: Context<{ Bindings: Env }>
): Promise<AuthenticatedUser> {
  return authorizeUser(requireDb(c.env), c.req.raw, ['boarder', 'landlord'], c.env.JWT_SECRET);
}

export function sideForUser(thread: MessageThreadRow, userId: number): MessageSide | null {
  if (thread.landlord_id === userId) return 'landlord';
  if (thread.boarder_id === userId) return 'boarder';

  return null;
}

export function counterpartIdFor(thread: MessageThreadRow, side: MessageSide): number {
  return side === 'landlord' ? thread.boarder_id : thread.landlord_id;
}

/** 404 for an unknown thread, 403 for a real thread the caller is not part of. */
export async function requireParticipant(
  db: Database,
  threadId: number,
  userId: number
): Promise<{ thread: MessageThreadRow; side: MessageSide }> {
  const thread = await findMessageThreadById(db, threadId);

  if (!thread) {
    throw new HttpError(404, 'Conversation not found', { code: 'thread_not_found' });
  }

  const side = sideForUser(thread, userId);

  if (!side) {
    throw new HttpError(403, 'You are not part of this conversation', {
      code: 'not_a_participant',
    });
  }

  return { thread, side };
}

/** An active block stops sends from both sides until it is removed (D18/R6). */
export function blockedError(): HttpError {
  return new HttpError(403, 'You can no longer message this person', { code: 'thread_blocked' });
}

export function parseAttachments(value: unknown): MessageAttachmentInput[] {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new HttpError(400, 'attachments must be an array', { code: 'invalid_attachments' });
  }

  if (value.length > MAX_ATTACHMENTS) {
    throw new HttpError(400, `A message can have at most ${MAX_ATTACHMENTS} images`, {
      code: 'too_many_attachments',
    });
  }

  return value.map(entry => {
    if (!isJsonRecord(entry)) {
      throw new HttpError(400, 'Each attachment needs a url', { code: 'invalid_attachments' });
    }

    const url = typeof entry.url === 'string' ? entry.url.trim() : '';

    if (!/^https?:\/\//i.test(url)) {
      throw new HttpError(400, 'Each attachment needs a url', { code: 'invalid_attachments' });
    }

    const key = typeof entry.key === 'string' && entry.key.trim() ? entry.key.trim() : null;

    return { url, key };
  });
}

export async function messageWithAttachments(db: Database, message: MessageRow) {
  const attachments = await listAttachmentsForMessages(db, [message.id]);

  return {
    id: message.id,
    sender_id: message.sender_id,
    body: message.body,
    property_id: message.property_id,
    read_at: message.read_at,
    created_at: message.created_at,
    attachments: attachments.map(attachment => ({
      url: attachment.file_url,
      key: attachment.file_key,
    })),
  };
}

export async function threadPayload(
  db: Database,
  input: { thread: MessageThreadRow; userId: number }
) {
  const summary = await findMessageThreadSummary(db, {
    threadId: input.thread.id,
    userId: input.userId,
  });

  if (!summary) {
    throw new HttpError(404, 'Conversation not found', { code: 'thread_not_found' });
  }

  return summary;
}
