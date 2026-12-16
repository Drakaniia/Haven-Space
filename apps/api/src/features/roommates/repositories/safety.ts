import { and, eq, isNotNull, sql } from 'drizzle-orm';

import { roommateBlocks, roommateProfiles, roommateReports, type Database } from '../../../db';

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
  db: Database,
  blockerId: number,
  blockedId: number
): Promise<void> {
  await db
    .insert(roommateBlocks)
    .values({ blocker_id: blockerId, blocked_id: blockedId })
    .onConflictDoNothing();
}

export async function deleteRoommateBlock(
  db: Database,
  blockerId: number,
  blockedId: number
): Promise<void> {
  await db
    .delete(roommateBlocks)
    .where(and(eq(roommateBlocks.blocker_id, blockerId), eq(roommateBlocks.blocked_id, blockedId)));
}

export async function listRoommateBlocks(
  db: Database,
  blockerId: number
): Promise<RoommateBlockRow[]> {
  const result = await db.execute(sql`
    SELECT b.blocked_id, COALESCE(rp.display_name, u.first_name) AS display_name, b.created_at
    FROM roommate_blocks b
    JOIN users u ON u.id = b.blocked_id
    LEFT JOIN roommate_profiles rp ON rp.user_id = b.blocked_id
    WHERE b.blocker_id = ${blockerId}
    ORDER BY b.created_at DESC
  `);

  return (result.rows as unknown as RoommateBlockRow[]) ?? [];
}

/** One open report per reporter and reported user: a repeat is a no-op. */
export async function insertRoommateReport(
  db: Database,
  input: { reporterId: number; reportedId: number; reason: RoommateReportReason; details: string }
): Promise<void> {
  await db
    .insert(roommateReports)
    .values({
      reporter_id: input.reporterId,
      reported_id: input.reportedId,
      reason: input.reason,
      details: input.details,
    })
    .onConflictDoNothing();
}

export async function listRoommateReports(
  db: Database,
  status: 'open' | 'resolved'
): Promise<RoommateReportRow[]> {
  const statusFilter = status === 'open' ? sql`r.status = 'open'` : sql`r.status <> 'open'`;
  const result = await db.execute(sql`
    SELECT r.*,
           ru.first_name || ' ' || ru.last_name AS reporter_name,
           tu.first_name || ' ' || tu.last_name AS reported_name,
           rp.display_name AS reported_display_name,
           rp.hidden_at AS reported_hidden_at
    FROM roommate_reports r
    JOIN users ru ON ru.id = r.reporter_id
    JOIN users tu ON tu.id = r.reported_id
    LEFT JOIN roommate_profiles rp ON rp.user_id = r.reported_id
    WHERE ${statusFilter}
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 200
  `);

  return (result.rows as unknown as RoommateReportRow[]) ?? [];
}

export async function findRoommateReport(
  db: Database,
  id: number
): Promise<{ id: number; reported_id: number; status: string } | null> {
  const [row] = await db
    .select({
      id: roommateReports.id,
      reported_id: roommateReports.reported_id,
      status: roommateReports.status,
    })
    .from(roommateReports)
    .where(eq(roommateReports.id, id))
    .limit(1);

  return row ?? null;
}

/**
 * Admin decision on an open report. `hide` takes the reported profile out of
 * discovery and closes every open report against that user; `dismiss` closes
 * just this one. False when the report was already resolved.
 */
export async function resolveRoommateReport(
  db: Database,
  input: { id: number; reportedId: number; adminId: number; action: 'dismiss' | 'hide' }
): Promise<boolean> {
  if (input.action === 'dismiss') {
    const updated = await db
      .update(roommateReports)
      .set({
        status: 'dismissed',
        resolved_by: input.adminId,
        resolved_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(and(eq(roommateReports.id, input.id), eq(roommateReports.status, 'open')))
      .returning({ id: roommateReports.id });

    return updated.length > 0;
  }

  return await db.transaction(async tx => {
    const resolved = await tx
      .update(roommateReports)
      .set({
        status: 'actioned',
        resolved_by: input.adminId,
        resolved_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(
        and(eq(roommateReports.reported_id, input.reportedId), eq(roommateReports.status, 'open'))
      )
      .returning({ id: roommateReports.id });

    await tx
      .update(roommateProfiles)
      .set({
        hidden_at: sql`COALESCE(${roommateProfiles.hidden_at}, CURRENT_TIMESTAMP)`,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(eq(roommateProfiles.user_id, input.reportedId));

    return resolved.length > 0;
  });
}

/** Admin lifts a hide; reports stay resolved. */
export async function unhideRoommateProfile(db: Database, userId: number): Promise<boolean> {
  const updated = await db
    .update(roommateProfiles)
    .set({
      hidden_at: null,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(roommateProfiles.user_id, userId), isNotNull(roommateProfiles.hidden_at)))
    .returning({ id: roommateProfiles.id });

  return updated.length > 0;
}
