/**
 * The active blocker, as the side that created it, or null. Either side may hold
 * at most one active block per thread (D18).
 */
export async function findActiveThreadBlock(
  db: D1Database,
  threadId: number
): Promise<{ blocked_by: number } | null> {
  const row = await db
    .prepare(
      `
        SELECT mb.blocked_by FROM message_blocks mb
        JOIN message_threads t ON t.id = mb.thread_id
        WHERE mb.thread_id = ? AND mb.removed_at IS NULL
          AND mb.blocked_by IN (t.landlord_id, t.boarder_id)
        LIMIT 1
      `
    )
    .bind(threadId)
    .first<{ blocked_by: number }>();

  return row ?? null;
}

export async function setThreadBlock(
  db: D1Database,
  input: { threadId: number; userId: number; blocked: boolean }
): Promise<void> {
  if (!input.blocked) {
    await db
      .prepare(
        `
          UPDATE message_blocks
          SET removed_at = CURRENT_TIMESTAMP
          WHERE thread_id = ? AND blocked_by = ? AND removed_at IS NULL
        `
      )
      .bind(input.threadId, input.userId)
      .run();

    return;
  }

  // Partial-unique: an existing active block makes this a no-op rather than an error.
  await db
    .prepare(
      `
        INSERT INTO message_blocks (thread_id, blocked_by)
        SELECT ?, ?
        WHERE NOT EXISTS (
          SELECT 1 FROM message_blocks
          WHERE thread_id = ? AND blocked_by = ? AND removed_at IS NULL
        )
      `
    )
    .bind(input.threadId, input.userId, input.threadId, input.userId)
    .run();
}

/** One open report per reporter per thread; a repeat is a no-op (R7). */
export async function insertMessageReport(
  db: D1Database,
  input: { threadId: number; reportedBy: number; reason: string; details: string | null }
): Promise<boolean> {
  const existing = await db
    .prepare(
      `
        SELECT id FROM message_reports
        WHERE thread_id = ? AND reported_by = ? AND status = 'open'
      `
    )
    .bind(input.threadId, input.reportedBy)
    .first<{ id: number }>();

  if (existing) {
    return false;
  }

  await db
    .prepare(
      `
        INSERT INTO message_reports (thread_id, reported_by, reason, details)
        VALUES (?, ?, ?, ?)
      `
    )
    .bind(input.threadId, input.reportedBy, input.reason, input.details)
    .run();

  return true;
}
