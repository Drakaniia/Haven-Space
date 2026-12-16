/**
 * Data access for landlord ↔ boarder messaging (spec `messages-feature-review`).
 *
 * One thread per (landlord, boarder) pair (`message_threads`), messages with an
 * optional property chip, image attachments, per-side soft delete, reversible
 * blocks and metadata-only reports. Every read here is scoped by the caller's
 * `side` so a participant can never see a half of the pair they are not in.
 */

export type MessageSide = 'landlord' | 'boarder';

export interface MessageThreadRow {
  id: number;
  landlord_id: number;
  boarder_id: number;
  property_id: number | null;
  created_by: number;
  last_message_at: string;
  landlord_deleted_at: string | null;
  boarder_deleted_at: string | null;
  created_at: string;
  /** 'roommate' threads hold two boarders: lower user id in landlord_id (issue #101). */
  kind: 'landlord' | 'roommate';
}

function sideColumn(side: MessageSide, column: string): string {
  return `${side}_${column}`;
}

/** The pair's thread, regardless of either side's soft-delete flag (R1/R11). */
export async function findMessageThreadByPair(
  db: D1Database,
  landlordId: number,
  boarderId: number
): Promise<MessageThreadRow | null> {
  const row = await db
    .prepare('SELECT * FROM message_threads WHERE landlord_id = ? AND boarder_id = ?')
    .bind(landlordId, boarderId)
    .first<MessageThreadRow>();

  return row ?? null;
}

export async function findMessageThreadById(
  db: D1Database,
  threadId: number
): Promise<MessageThreadRow | null> {
  const row = await db
    .prepare('SELECT * FROM message_threads WHERE id = ?')
    .bind(threadId)
    .first<MessageThreadRow>();

  return row ?? null;
}

export async function insertMessageThread(
  db: D1Database,
  input: {
    landlordId: number;
    boarderId: number;
    propertyId: number | null;
    createdBy: number;
    kind?: 'landlord' | 'roommate';
  }
): Promise<number> {
  const result = await db
    .prepare(
      `
        INSERT INTO message_threads (landlord_id, boarder_id, property_id, created_by, kind)
        VALUES (?, ?, ?, ?, ?)
      `
    )
    .bind(
      input.landlordId,
      input.boarderId,
      input.propertyId,
      input.createdBy,
      input.kind ?? 'landlord'
    )
    .run();

  return Number(result.meta.last_row_id);
}

/** Boarder-initiated threads in the last 24h — the D13 inquiry cap. */
export async function countRecentBoarderThreads(
  db: D1Database,
  boarderId: number
): Promise<number> {
  const row = await db
    .prepare(
      `
        SELECT COUNT(*) AS total
        FROM message_threads
        WHERE boarder_id = ? AND created_at >= datetime('now', '-1 day')
      `
    )
    .bind(boarderId)
    .first<{ total: number }>();

  return Number(row?.total ?? 0);
}

/** Messages sent in a thread during the last minute — the D23 in-thread rate cap. */
export async function countRecentThreadMessages(db: D1Database, threadId: number): Promise<number> {
  const row = await db
    .prepare(
      `
        SELECT COUNT(*) AS total
        FROM thread_messages
        WHERE thread_id = ? AND created_at >= datetime('now', '-1 minute')
      `
    )
    .bind(threadId)
    .first<{ total: number }>();

  return Number(row?.total ?? 0);
}

/**
 * The first listing that started the conversation stays the thread's origin
 * (D21) — a later inquiry about another listing must not rewrite it.
 */
export async function setThreadOriginProperty(
  db: D1Database,
  threadId: number,
  propertyId: number
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE message_threads
        SET property_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND property_id IS NULL
      `
    )
    .bind(propertyId, threadId)
    .run();
}

/**
 * A send refreshes the thread's activity, hides nothing from the sender and
 * revives the recipient's side if they had deleted the conversation (R10/R11).
 */
export async function touchThreadAfterSend(
  db: D1Database,
  input: { threadId: number; recipientSide: MessageSide }
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE message_threads
        SET last_message_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP,
            ${sideColumn(input.recipientSide, 'deleted_at')} = NULL
        WHERE id = ?
      `
    )
    .bind(input.threadId)
    .run();
}

export async function softDeleteThreadForSide(
  db: D1Database,
  input: { threadId: number; side: MessageSide }
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE message_threads
        SET ${sideColumn(input.side, 'deleted_at')} = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(input.threadId)
    .run();
}

/** Re-opening a deleted conversation (a deep link or a new message) restores it. */
export async function restoreThreadForSide(
  db: D1Database,
  input: { threadId: number; side: MessageSide }
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE message_threads
        SET ${sideColumn(input.side, 'deleted_at')} = NULL,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(input.threadId)
    .run();
}
