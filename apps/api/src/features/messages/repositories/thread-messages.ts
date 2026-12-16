import { and, asc, desc, eq, inArray, isNull, lt, ne, sql } from 'drizzle-orm';

import {
  messageAttachments,
  notifications,
  threadMessages,
  users,
  type Database,
} from '../../../db';
import { isNotificationMuted } from '../../account/repositories/notification-preferences';

export interface MessageRow {
  id: number;
  thread_id: number;
  sender_id: number;
  body: string;
  property_id: number | null;
  read_at: string | null;
  created_at: string;
  deleted_at: string | null;
}

export interface MessageAttachmentRow {
  id: number;
  message_id: number;
  file_url: string;
  file_key: string | null;
  display_order: number;
}

export interface MessageAttachmentInput {
  url: string;
  key: string | null;
}

/**
 * A page of messages, oldest-last for direct rendering. `beforeId` pages upward
 * from the top (D24) and `deleted_at` hides moderated rows only — per-side
 * deletes live on the thread, not per message.
 */
export async function listThreadMessages(
  db: Database,
  input: { threadId: number; beforeId?: number; limit: number }
): Promise<MessageRow[]> {
  const conditions = [
    eq(threadMessages.thread_id, input.threadId),
    isNull(threadMessages.deleted_at),
  ];

  if (input.beforeId) {
    conditions.push(lt(threadMessages.id, input.beforeId));
  }

  const rows = await db
    .select()
    .from(threadMessages)
    .where(and(...conditions))
    .orderBy(desc(threadMessages.id))
    .limit(input.limit);

  // Queried newest-first so `LIMIT` takes the newest page; rendered oldest-first.
  return rows.reverse();
}

export async function listAttachmentsForMessages(
  db: Database,
  messageIds: number[]
): Promise<MessageAttachmentRow[]> {
  if (messageIds.length === 0) {
    return [];
  }

  return await db
    .select({
      id: messageAttachments.id,
      message_id: messageAttachments.message_id,
      file_url: messageAttachments.file_url,
      file_key: messageAttachments.file_key,
      display_order: messageAttachments.display_order,
    })
    .from(messageAttachments)
    .where(inArray(messageAttachments.message_id, messageIds))
    .orderBy(
      asc(messageAttachments.message_id),
      asc(messageAttachments.display_order),
      asc(messageAttachments.id)
    );
}

export async function insertMessage(
  db: Database,
  input: {
    threadId: number;
    senderId: number;
    body: string;
    propertyId: number | null;
    attachments: MessageAttachmentInput[];
  }
): Promise<number> {
  const [created] = await db
    .insert(threadMessages)
    .values({
      thread_id: input.threadId,
      sender_id: input.senderId,
      body: input.body,
      property_id: input.propertyId,
    })
    .returning({ id: threadMessages.id });

  const messageId = Number(created?.id ?? 0);

  if (input.attachments.length > 0) {
    await db.insert(messageAttachments).values(
      input.attachments.map((attachment, index) => ({
        message_id: messageId,
        file_url: attachment.url,
        file_key: attachment.key,
        display_order: index,
      }))
    );
  }

  return messageId;
}

export async function markThreadRead(
  db: Database,
  input: { threadId: number; readerId: number }
): Promise<void> {
  await db
    .update(threadMessages)
    .set({ read_at: sql`CURRENT_TIMESTAMP` })
    .where(
      and(
        eq(threadMessages.thread_id, input.threadId),
        ne(threadMessages.sender_id, input.readerId),
        isNull(threadMessages.read_at)
      )
    );

  // The bell's row is a pointer to this thread, not a second unread counter: once the
  // thread is open its `message` notifications are read too, so the bell agrees with the
  // nav total instead of nagging about a conversation the reader has already seen (R9).
  await db
    .update(notifications)
    .set({
      is_read: true,
      read_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(notifications.user_id, input.readerId),
        eq(notifications.type, 'message'),
        eq(notifications.is_read, false),
        isNull(notifications.deleted_at),
        sql`${notifications.metadata}->>'thread_id' = ${String(input.threadId)}`
      )
    );
}

/**
 * One `message` notification per send — title only, never a body (D9/R10).
 * Skipped for a recipient whose account cannot sign in (Q4 default).
 */
export async function insertMessageNotification(
  db: Database,
  input: { recipientId: number; senderName: string; threadId: number; senderId: number }
): Promise<void> {
  const [recipient] = await db
    .select({ account_status: users.account_status })
    .from(users)
    .where(eq(users.id, input.recipientId))
    .limit(1);

  if (recipient && ['suspended', 'banned'].includes(recipient.account_status)) {
    return;
  }

  // Muted Messages suppresses the bell row only — the message itself is already
  // stored and still reaches the inbox (spec `settings-signin-method` §7.3).
  if (await isNotificationMuted(db, input.recipientId, 'message')) {
    return;
  }

  await db.insert(notifications).values({
    user_id: input.recipientId,
    type: 'message',
    title: `New message from ${input.senderName || 'Haven Space'}`,
    message: '',
    metadata: { thread_id: input.threadId, sender_id: input.senderId },
  });
}
