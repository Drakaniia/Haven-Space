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
  db: D1Database,
  input: { threadId: number; beforeId?: number; limit: number }
): Promise<MessageRow[]> {
  const conditions = ['thread_id = ?', 'deleted_at IS NULL'];
  const binds: unknown[] = [input.threadId];

  if (input.beforeId) {
    conditions.push('id < ?');
    binds.push(input.beforeId);
  }

  binds.push(input.limit);

  const result = await db
    .prepare(
      `
        SELECT * FROM thread_messages
        WHERE ${conditions.join(' AND ')}
        ORDER BY id DESC
        LIMIT ?
      `
    )
    .bind(...binds)
    .all<MessageRow>();

  // Queried newest-first so `LIMIT` takes the newest page; rendered oldest-first.
  return (result.results ?? []).reverse();
}

export async function listAttachmentsForMessages(
  db: D1Database,
  messageIds: number[]
): Promise<MessageAttachmentRow[]> {
  if (messageIds.length === 0) {
    return [];
  }

  const placeholders = messageIds.map(() => '?').join(', ');
  const result = await db
    .prepare(
      `
        SELECT * FROM message_attachments
        WHERE message_id IN (${placeholders})
        ORDER BY message_id, display_order, id
      `
    )
    .bind(...messageIds)
    .all<MessageAttachmentRow>();

  return result.results ?? [];
}

export async function insertMessage(
  db: D1Database,
  input: {
    threadId: number;
    senderId: number;
    body: string;
    propertyId: number | null;
    attachments: MessageAttachmentInput[];
  }
): Promise<number> {
  const result = await db
    .prepare(
      `
        INSERT INTO thread_messages (thread_id, sender_id, body, property_id)
        VALUES (?, ?, ?, ?)
      `
    )
    .bind(input.threadId, input.senderId, input.body, input.propertyId)
    .run();

  const messageId = Number(result.meta.last_row_id);

  for (const [index, attachment] of input.attachments.entries()) {
    await db
      .prepare(
        `
          INSERT INTO message_attachments (message_id, file_url, file_key, display_order)
          VALUES (?, ?, ?, ?)
        `
      )
      .bind(messageId, attachment.url, attachment.key, index)
      .run();
  }

  return messageId;
}

export async function markThreadRead(
  db: D1Database,
  input: { threadId: number; readerId: number }
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE thread_messages
        SET read_at = CURRENT_TIMESTAMP
        WHERE thread_id = ? AND sender_id <> ? AND read_at IS NULL
      `
    )
    .bind(input.threadId, input.readerId)
    .run();

  // The bell's row is a pointer to this thread, not a second unread counter: once the
  // thread is open its `message` notifications are read too, so the bell agrees with the
  // nav total instead of nagging about a conversation the reader has already seen (R9).
  await db
    .prepare(
      `
        UPDATE notifications
        SET is_read = 1,
            read_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
          AND type = 'message'
          AND is_read = 0
          AND deleted_at IS NULL
          AND json_extract(metadata, '$.thread_id') = ?
      `
    )
    .bind(input.readerId, input.threadId)
    .run();
}

/**
 * One `message` notification per send — title only, never a body (D9/R10).
 * Skipped for a recipient whose account cannot sign in (Q4 default).
 */
export async function insertMessageNotification(
  db: D1Database,
  input: { recipientId: number; senderName: string; threadId: number; senderId: number }
): Promise<void> {
  const recipient = await db
    .prepare('SELECT account_status FROM users WHERE id = ?')
    .bind(input.recipientId)
    .first<{ account_status: string }>();

  if (recipient && ['suspended', 'banned'].includes(recipient.account_status)) {
    return;
  }

  // Muted Messages suppresses the bell row only — the message itself is already
  // stored and still reaches the inbox (spec `settings-signin-method` §7.3).
  if (await isNotificationMuted(db, input.recipientId, 'message')) {
    return;
  }

  await db
    .prepare(
      `
        INSERT INTO notifications (user_id, type, title, message, metadata)
        VALUES (?, 'message', ?, '', ?)
      `
    )
    .bind(
      input.recipientId,
      `New message from ${input.senderName || 'Haven Space'}`,
      JSON.stringify({ thread_id: input.threadId, sender_id: input.senderId })
    )
    .run();
}
