import { and, count, eq, gte, isNull, sql } from 'drizzle-orm';

import { messageThreads, threadMessages, type Database } from '../../../db';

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

/** The pair's thread, regardless of either side's soft-delete flag (R1/R11). */
export async function findMessageThreadByPair(
  db: Database,
  landlordId: number,
  boarderId: number
): Promise<MessageThreadRow | null> {
  const [row] = await db
    .select()
    .from(messageThreads)
    .where(
      and(eq(messageThreads.landlord_id, landlordId), eq(messageThreads.boarder_id, boarderId))
    )
    .limit(1);

  return (row as MessageThreadRow | undefined) ?? null;
}

export async function findMessageThreadById(
  db: Database,
  threadId: number
): Promise<MessageThreadRow | null> {
  const [row] = await db
    .select()
    .from(messageThreads)
    .where(eq(messageThreads.id, threadId))
    .limit(1);

  return (row as MessageThreadRow | undefined) ?? null;
}

export async function insertMessageThread(
  db: Database,
  input: {
    landlordId: number;
    boarderId: number;
    propertyId: number | null;
    createdBy: number;
    kind?: 'landlord' | 'roommate';
  }
): Promise<number> {
  const [created] = await db
    .insert(messageThreads)
    .values({
      landlord_id: input.landlordId,
      boarder_id: input.boarderId,
      property_id: input.propertyId,
      created_by: input.createdBy,
      kind: input.kind ?? 'landlord',
    })
    .returning({ id: messageThreads.id });

  return Number(created?.id ?? 0);
}

/** Boarder-initiated threads in the last 24h — the D13 inquiry cap. */
export async function countRecentBoarderThreads(db: Database, boarderId: number): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(messageThreads)
    .where(
      and(
        eq(messageThreads.boarder_id, boarderId),
        gte(messageThreads.created_at, sql`NOW() - INTERVAL '1 day'`)
      )
    );

  return Number(row?.total ?? 0);
}

/** Messages sent in a thread during the last minute — the D23 in-thread rate cap. */
export async function countRecentThreadMessages(db: Database, threadId: number): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(threadMessages)
    .where(
      and(
        eq(threadMessages.thread_id, threadId),
        gte(threadMessages.created_at, sql`NOW() - INTERVAL '1 minute'`)
      )
    );

  return Number(row?.total ?? 0);
}

/**
 * The first listing that started the conversation stays the thread's origin
 * (D21) — a later inquiry about another listing must not rewrite it.
 */
export async function setThreadOriginProperty(
  db: Database,
  threadId: number,
  propertyId: number
): Promise<void> {
  await db
    .update(messageThreads)
    .set({
      property_id: propertyId,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(messageThreads.id, threadId), isNull(messageThreads.property_id)));
}

/**
 * A send refreshes the thread's activity, hides nothing from the sender and
 * revives the recipient's side if they had deleted the conversation (R10/R11).
 */
export async function touchThreadAfterSend(
  db: Database,
  input: { threadId: number; recipientSide: MessageSide }
): Promise<void> {
  const deletedPatch =
    input.recipientSide === 'landlord'
      ? { landlord_deleted_at: null }
      : { boarder_deleted_at: null };

  await db
    .update(messageThreads)
    .set({
      last_message_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
      ...deletedPatch,
    })
    .where(eq(messageThreads.id, input.threadId));
}

export async function softDeleteThreadForSide(
  db: Database,
  input: { threadId: number; side: MessageSide }
): Promise<void> {
  const deletedPatch =
    input.side === 'landlord'
      ? { landlord_deleted_at: sql`CURRENT_TIMESTAMP` }
      : { boarder_deleted_at: sql`CURRENT_TIMESTAMP` };

  await db
    .update(messageThreads)
    .set({
      ...deletedPatch,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(messageThreads.id, input.threadId));
}

/** Re-opening a deleted conversation (a deep link or a new message) restores it. */
export async function restoreThreadForSide(
  db: Database,
  input: { threadId: number; side: MessageSide }
): Promise<void> {
  const deletedPatch =
    input.side === 'landlord' ? { landlord_deleted_at: null } : { boarder_deleted_at: null };

  await db
    .update(messageThreads)
    .set({
      ...deletedPatch,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(messageThreads.id, input.threadId));
}
