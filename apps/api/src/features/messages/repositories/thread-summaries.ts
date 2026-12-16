/** A thread plus everything the inbox row and the thread header need. */
export interface MessageThreadSummary {
  id: number;
  kind: 'landlord' | 'roommate';
  property_id: number | null;
  property_title: string | null;
  counterpart_id: number;
  counterpart_first_name: string;
  counterpart_last_name: string;
  counterpart_avatar_url: string | null;
  last_message_at: string;
  created_at: string;
  last_body: string | null;
  last_sender_id: number | null;
  /** Attachments on the newest visible message, so an image-only row still previews. */
  last_attachment_count: number;
  unread_count: number;
  /** `1` while the caller's block is active (they blocked the counterpart). */
  blocked_by_me: number;
  /** `1` while the counterpart's block is active (they blocked the caller). */
  blocked_me: number;
}

const threadSummarySelect = `
  SELECT
    t.id,
    t.kind,
    t.property_id,
    t.last_message_at,
    t.created_at,
    p.title AS property_title,
    CASE WHEN t.landlord_id = ? THEN t.boarder_id ELSE t.landlord_id END AS counterpart_id,
    CASE WHEN t.landlord_id = ? THEN bu.first_name ELSE lu.first_name END AS counterpart_first_name,
    CASE WHEN t.landlord_id = ? THEN bu.last_name ELSE lu.last_name END AS counterpart_last_name,
    CASE WHEN t.landlord_id = ? THEN bu.avatar_url ELSE lu.avatar_url END AS counterpart_avatar_url,
    lm.body AS last_body,
    lm.sender_id AS last_sender_id,
    COALESCE((
      SELECT COUNT(*) FROM message_attachments ma WHERE ma.message_id = lm.id
    ), 0) AS last_attachment_count,
    COALESCE((
      SELECT COUNT(*) FROM thread_messages um
      WHERE um.thread_id = t.id
        AND um.read_at IS NULL
        AND um.sender_id <> ?
        AND um.deleted_at IS NULL
    ), 0) AS unread_count,
    CASE WHEN EXISTS (
      SELECT 1 FROM message_blocks mb
      WHERE mb.thread_id = t.id AND mb.blocked_by = ? AND mb.removed_at IS NULL
    ) THEN 1 ELSE 0 END AS blocked_by_me,
    CASE WHEN EXISTS (
      SELECT 1 FROM message_blocks mb
      WHERE mb.thread_id = t.id AND mb.blocked_by <> ? AND mb.removed_at IS NULL
    ) THEN 1 ELSE 0 END AS blocked_me
  FROM message_threads t
  JOIN users lu ON lu.id = t.landlord_id
  JOIN users bu ON bu.id = t.boarder_id
  LEFT JOIN properties p ON p.id = t.property_id
  LEFT JOIN thread_messages lm ON lm.id = (
    SELECT id FROM thread_messages m
    WHERE m.thread_id = t.id AND m.deleted_at IS NULL
    ORDER BY m.id DESC LIMIT 1
  )
`;

function threadSummaryBinds(userId: number): unknown[] {
  return [userId, userId, userId, userId, userId, userId, userId];
}

/**
 * Threads the user sits in, by either slot, minus the ones they soft-deleted. A
 * boarder appears in the landlord slot only on roommate threads (issue #101).
 */
const memberOfThreadClause = `
  ((t.landlord_id = ? AND t.landlord_deleted_at IS NULL)
    OR (t.boarder_id = ? AND t.boarder_deleted_at IS NULL))
`;

/** The caller's inbox, newest activity first (R2: their own soft-delete filter only). */
export async function listMessageThreadsForUser(
  db: D1Database,
  input: { userId: number }
): Promise<MessageThreadSummary[]> {
  const result = await db
    .prepare(
      `
        ${threadSummarySelect}
        WHERE ${memberOfThreadClause}
        ORDER BY t.last_message_at DESC, t.id DESC
      `
    )
    .bind(...threadSummaryBinds(input.userId), input.userId, input.userId)
    .all<MessageThreadSummary>();

  return (result.results ?? []).map(row => ({
    ...row,
    unread_count: Number(row.unread_count),
    blocked_by_me: Number(row.blocked_by_me),
    blocked_me: Number(row.blocked_me),
  }));
}

/** One thread with its header context, for a participant of either side. */
export async function findMessageThreadSummary(
  db: D1Database,
  input: { threadId: number; userId: number }
): Promise<MessageThreadSummary | null> {
  const row = await db
    .prepare(
      `
        ${threadSummarySelect}
        WHERE t.id = ?
      `
    )
    .bind(...threadSummaryBinds(input.userId), input.threadId)
    .first<MessageThreadSummary>();

  if (!row) {
    return null;
  }

  return {
    ...row,
    unread_count: Number(row.unread_count),
    blocked_by_me: Number(row.blocked_by_me),
    blocked_me: Number(row.blocked_me),
  };
}

/** Unread total for the nav badge — same side filter as the inbox (R9). */
export async function countUnreadMessagesForUser(
  db: D1Database,
  input: { userId: number }
): Promise<number> {
  const row = await db
    .prepare(
      `
        SELECT COUNT(*) AS total
        FROM thread_messages m
        JOIN message_threads t ON t.id = m.thread_id
        WHERE m.sender_id <> ?
          AND m.read_at IS NULL
          AND m.deleted_at IS NULL
          AND ${memberOfThreadClause}
      `
    )
    .bind(input.userId, input.userId, input.userId)
    .first<{ total: number }>();

  return Number(row?.total ?? 0);
}
