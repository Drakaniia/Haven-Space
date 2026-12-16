import type { Hono } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { HttpError, jsonResponse } from '../../../lib/http';
import { uploadFilesToUploadThing } from '../../../lib/uploadthing';
import { readJsonObject } from '../../../lib/validation';
import { findInquiryProperty, findMessageUser } from '../repositories/message-context';
import { findActiveThreadBlock } from '../repositories/message-moderation';
import {
  countRecentThreadMessages,
  touchThreadAfterSend,
  type MessageSide,
} from '../repositories/messages';
import {
  insertMessage,
  insertMessageNotification,
  listThreadMessages,
} from '../repositories/thread-messages';
import { maxPhotoSizeBytes } from '../../landlord/routes/shared';
import { findActiveConnectionBetween } from '../../roommates/repositories';
import {
  ATTACHMENT_TYPES,
  IN_THREAD_RATE_LIMIT,
  MAX_ATTACHMENTS,
  MAX_BODY_CHARS,
  MESSAGES_PER_PAGE,
  blockedError,
  counterpartIdFor,
  messageWithAttachments,
  parseAttachments,
  positiveInt,
  requireMessagingUser,
  requireParticipant,
} from './shared';

export function registerSendingRoutes(routes: Hono<{ Bindings: Env }>) {
  /** `POST /api/messages/threads/:id/messages` — send (R3/R4/R6/R10/R13). */
  routes.post('/api/messages/threads/:id/messages', async c => {
    const db = requireDb(c.env);
    const user = await requireMessagingUser(c);
    const threadId = positiveInt(c.req.param('id'));

    if (!threadId) {
      throw new HttpError(404, 'Conversation not found', { code: 'thread_not_found' });
    }

    const { thread, side } = await requireParticipant(db, threadId, user.user_id);
    const body = await readJsonObject(c.req.raw);
    const text = typeof body.body === 'string' ? body.body.trim() : '';
    const attachments = parseAttachments(body.attachments);

    if (text.length > MAX_BODY_CHARS) {
      throw new HttpError(400, `Messages are limited to ${MAX_BODY_CHARS} characters`, {
        code: 'body_too_long',
      });
    }

    if (!text && attachments.length === 0) {
      throw new HttpError(400, 'Write a message or attach an image', { code: 'empty_message' });
    }

    if (await findActiveThreadBlock(db, threadId)) {
      throw blockedError();
    }

    // Roommate threads stay readable after a disconnect, but only connected
    // roommates can keep writing (issue #101).
    if (
      thread.kind === 'roommate' &&
      !(await findActiveConnectionBetween(db, thread.landlord_id, thread.boarder_id))
    ) {
      throw new HttpError(403, 'You are no longer connected with this roommate', {
        code: 'roommate_not_connected',
      });
    }

    if ((await countRecentThreadMessages(db, threadId)) >= IN_THREAD_RATE_LIMIT) {
      throw new HttpError(429, 'You are sending messages too quickly. Try again in a minute.', {
        code: 'message_rate_limited',
      });
    }

    // Roommate threads carry no listing chips; rooms are coordinated through proposals.
    let propertyId =
      thread.kind === 'roommate' ? null : positiveInt(body.property_id) ?? thread.property_id;

    if (propertyId && propertyId !== thread.property_id) {
      const property = await findInquiryProperty(db, propertyId);

      if (!property || property.landlord_id !== thread.landlord_id) {
        throw new HttpError(400, 'That listing belongs to another landlord', {
          code: 'property_landlord_mismatch',
        });
      }
    }

    const messageId = await insertMessage(db, {
      threadId,
      senderId: user.user_id,
      body: text,
      propertyId: propertyId ?? null,
      attachments,
    });
    const message = (await listThreadMessages(db, { threadId, limit: MESSAGES_PER_PAGE })).find(
      row => row.id === messageId
    );

    if (!message) {
      throw new HttpError(500, 'Message could not be created');
    }

    const recipientSide: MessageSide = side === 'landlord' ? 'boarder' : 'landlord';
    const sender = await findMessageUser(db, user.user_id);

    await touchThreadAfterSend(db, { threadId, recipientSide });
    await insertMessageNotification(db, {
      recipientId: counterpartIdFor(thread, side),
      senderName: `${sender?.first_name ?? ''} ${sender?.last_name ?? ''}`.trim(),
      threadId,
      senderId: user.user_id,
    });

    return jsonResponse({ data: { message: await messageWithAttachments(db, message) } }, 201);
  });

  /**
   * `POST /api/messages/attachments` — image upload for the composer (D28/R13).
   *
   * Uploads only; the URLs are what `POST .../messages` persists, so a failed
   * upload never leaves a half-written message behind.
   */
  routes.post('/api/messages/attachments', async c => {
    const user = await requireMessagingUser(c);
    const formData = await c.req.formData();
    const files = [
      ...(formData.getAll('attachments[]') as unknown[]),
      ...(formData.getAll('attachments') as unknown[]),
    ].filter((value): value is File => value instanceof File && value.size > 0);

    if (files.length === 0) {
      throw new HttpError(400, 'Choose at least one image', { code: 'no_files' });
    }

    if (files.length > MAX_ATTACHMENTS) {
      throw new HttpError(400, `A message can have at most ${MAX_ATTACHMENTS} images`, {
        code: 'too_many_attachments',
      });
    }

    for (const file of files) {
      if (!ATTACHMENT_TYPES.includes(file.type)) {
        throw new HttpError(400, 'Messages only accept PNG, JPEG, WebP or GIF images', {
          code: 'unsupported_file_type',
        });
      }

      if (file.size > maxPhotoSizeBytes) {
        throw new HttpError(400, 'Each image must be 5 MB or smaller', {
          code: 'file_too_large',
        });
      }
    }

    const results = await uploadFilesToUploadThing(c.env, files, {
      source: 'message',
      user_id: user.user_id,
    });
    const uploaded = results
      .map(result => result.data)
      .filter((data): data is NonNullable<typeof data> => Boolean(data))
      .map(data => ({
        url: data.ufsUrl ?? data.url ?? data.appUrl ?? '',
        key: data.key,
      }))
      .filter(attachment => attachment.url);

    if (uploaded.length !== files.length) {
      throw new HttpError(502, 'Some images could not be uploaded', { code: 'upload_failed' });
    }

    return jsonResponse({ data: uploaded }, 201);
  });
}
