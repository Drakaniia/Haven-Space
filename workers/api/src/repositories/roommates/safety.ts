/** Roommate blocks and reports (issue #101). */

export const ROOMMATE_REPORT_REASONS = [
  'fake_profile',
  'harassment',
  'inappropriate',
  'scam',
  'other',
] as const;

export type RoommateReportReason = (typeof ROOMMATE_REPORT_REASONS)[number];

export interface RoommateBlockRow {
  blocked_id: number;
  display_name: string | null;
  created_at: string;
}

export interface RoommateReportRow {
  id: number;
  reporter_id: number;
  reported_id: number;
  reason: RoommateReportReason;
  details: string;
  status: 'open' | 'dismissed' | 'actioned';
  resolved_by: number | null;
  resolved_at: string | null;
  created_at: string;
  reporter_name: string;
  reported_name: string;
  reported_display_name: string | null;
  reported_hidden_at: string | null;
}

export async function insertRoommateBlock(
  db: D1Database,
  blockerId: number,
  blockedId: number
): Promise<void> {
  await db
    .prepare('INSERT OR IGNORE INTO roommate_blocks (blocker_id, blocked_id) VALUES (?, ?)')
    .bind(blockerId, blockedId)
    .run();
}

export async function deleteRoommateBlock(
  db: D1Database,
  blockerId: number,
  blockedId: number
): Promise<void> {
  await db
    .prepare('DELETE FROM roommate_blocks WHERE blocker_id = ? AND blocked_id = ?')
    .bind(blockerId, blockedId)
    .run();
}

export async function listRoommateBlocks(
  db: D1Database,
  blockerId: number
): Promise<RoommateBlockRow[]> {
  const result = await db
    .prepare(
      `
        SELECT b.blocked_id, COALESCE(rp.display_name, u.first_name) AS display_name, b.created_at
        FROM roommate_blocks b
        JOIN users u ON u.id = b.blocked_id
        LEFT JOIN roommate_profiles rp ON rp.user_id = b.blocked_id
        WHERE b.blocker_id = ?
        ORDER BY b.created_at DESC
      `
    )
    .bind(blockerId)
    .all<RoommateBlockRow>();

  return result.results ?? [];
}

/** One open report per reporter and reported user: a repeat is a no-op. */
export async function insertRoommateReport(
  db: D1Database,
  input: { reporterId: number; reportedId: number; reason: RoommateReportReason; details: string }
): Promise<void> {
  await db
    .prepare(
      `
        INSERT OR IGNORE INTO roommate_reports (reporter_id, reported_id, reason, details)
        VALUES (?, ?, ?, ?)
      `
    )
    .bind(input.reporterId, input.reportedId, input.reason, input.details)
    .run();
}

export async function listRoommateReports(
  db: D1Database,
  status: 'open' | 'resolved'
): Promise<RoommateReportRow[]> {
  const result = await db
    .prepare(
      `
        SELECT r.*,
               ru.first_name || ' ' || ru.last_name AS reporter_name,
               tu.first_name || ' ' || tu.last_name AS reported_name,
               rp.display_name AS reported_display_name,
               rp.hidden_at AS reported_hidden_at
        FROM roommate_reports r
        JOIN users ru ON ru.id = r.reporter_id
        JOIN users tu ON tu.id = r.reported_id
        LEFT JOIN roommate_profiles rp ON rp.user_id = r.reported_id
        WHERE ${status === 'open' ? "r.status = 'open'" : "r.status <> 'open'"}
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT 200
      `
    )
    .bind()
    .all<RoommateReportRow>();

  return result.results ?? [];
}

export async function findRoommateReport(
  db: D1Database,
  id: number
): Promise<{ id: number; reported_id: number; status: string } | null> {
  return await db
    .prepare('SELECT id, reported_id, status FROM roommate_reports WHERE id = ?')
    .bind(id)
    .first<{ id: number; reported_id: number; status: string }>();
}

/**
 * Admin decision on an open report. `hide` takes the reported profile out of
 * discovery and closes every open report against that user; `dismiss` closes
 * just this one. False when the report was already resolved.
 */
export async function resolveRoommateReport(
  db: D1Database,
  input: { id: number; reportedId: number; adminId: number; action: 'dismiss' | 'hide' }
): Promise<boolean> {
  if (input.action === 'dismiss') {
    const result = await db
      .prepare(
        `
          UPDATE roommate_reports
          SET status = 'dismissed', resolved_by = ?, resolved_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'open'
        `
      )
      .bind(input.adminId, input.id)
      .run();

    return Number(result.meta.changes ?? 0) > 0;
  }

  const [resolved] = await db.batch([
    db
      .prepare(
        `
          UPDATE roommate_reports
          SET status = 'actioned', resolved_by = ?, resolved_at = CURRENT_TIMESTAMP
          WHERE reported_id = ? AND status = 'open'
        `
      )
      .bind(input.adminId, input.reportedId),
    db
      .prepare(
        `
          UPDATE roommate_profiles
          SET hidden_at = COALESCE(hidden_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP
          WHERE user_id = ?
        `
      )
      .bind(input.reportedId),
  ]);

  return Number(resolved.meta.changes ?? 0) > 0;
}

/** Admin lifts a hide; reports stay resolved. */
export async function unhideRoommateProfile(db: D1Database, userId: number): Promise<boolean> {
  const result = await db
    .prepare(
      `
        UPDATE roommate_profiles
        SET hidden_at = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ? AND hidden_at IS NOT NULL
      `
    )
    .bind(userId)
    .run();

  return Number(result.meta.changes ?? 0) > 0;
}
