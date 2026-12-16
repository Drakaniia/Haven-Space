import { and, eq, isNull, sql } from 'drizzle-orm';

import { messageBlocks, messageReports, type Database } from '../../../db';

/**
 * The active blocker, as the side that created it, or null. Either side may hold
 * at most one active block per thread (D18).
 */
export async function findActiveThreadBlock(
  db: Database,
  threadId: number
): Promise<{ blocked_by: number } | null> {
  const result = await db.execute(sql`
    SELECT mb.blocked_by FROM message_blocks mb
    JOIN message_threads t ON t.id = mb.thread_id
    WHERE mb.thread_id = ${threadId} AND mb.removed_at IS NULL
      AND mb.blocked_by IN (t.landlord_id, t.boarder_id)
    LIMIT 1
  `);

  return (result.rows[0] as unknown as { blocked_by: number } | undefined) ?? null;
}

export async function setThreadBlock(
  db: Database,
  input: { threadId: number; userId: number; blocked: boolean }
): Promise<void> {
  if (!input.blocked) {
    await db
      .update(messageBlocks)
      .set({ removed_at: sql`CURRENT_TIMESTAMP` })
      .where(
        and(
          eq(messageBlocks.thread_id, input.threadId),
          eq(messageBlocks.blocked_by, input.userId),
          isNull(messageBlocks.removed_at)
        )
      );

    return;
  }

  // Partial-unique: an existing active block makes this a no-op rather than an error.
  await db.execute(sql`
    INSERT INTO message_blocks (thread_id, blocked_by)
    SELECT ${input.threadId}, ${input.userId}
    WHERE NOT EXISTS (
      SELECT 1 FROM message_blocks
      WHERE thread_id = ${input.threadId} AND blocked_by = ${input.userId} AND removed_at IS NULL
    )
  `);
}

/** One open report per reporter per thread; a repeat is a no-op (R7). */
export async function insertMessageReport(
  db: Database,
  input: { threadId: number; reportedBy: number; reason: string; details: string | null }
): Promise<boolean> {
  const [existing] = await db
    .select({ id: messageReports.id })
    .from(messageReports)
    .where(
      and(
        eq(messageReports.thread_id, input.threadId),
        eq(messageReports.reported_by, input.reportedBy),
        eq(messageReports.status, 'open')
      )
    )
    .limit(1);

  if (existing) {
    return false;
  }

  await db.insert(messageReports).values({
    thread_id: input.threadId,
    reported_by: input.reportedBy,
    reason: input.reason,
    details: input.details,
  });

  return true;
}
