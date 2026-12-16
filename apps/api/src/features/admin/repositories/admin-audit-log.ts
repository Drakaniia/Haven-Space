import { count, desc, eq, sql } from 'drizzle-orm';

import type { AdminAuditLogEntry } from '@haven-space/contracts/admin';

import { adminAuditLog, users, type Database } from '../../../db';
import { normalizeLimit, normalizeOffset } from './admin-dashboard';

/**
 * Read side of the admin audit trail. The table existed since migration 0017 and
 * was only ever written to (BUG-10), so admins could not see who did what.
 */
export async function listAdminAuditLog(
  db: Database,
  input: { limit?: string; offset?: string } = {}
): Promise<{ data: AdminAuditLogEntry[]; meta: { total: number; limit: number; offset: number } }> {
  const limit = normalizeLimit(input.limit);
  const offset = normalizeOffset(input.offset);

  const [totalRow] = await db.select({ total: count() }).from(adminAuditLog);

  const rows = await db
    .select({
      id: adminAuditLog.id,
      actor_id: adminAuditLog.actor_id,
      entity: adminAuditLog.entity,
      action: adminAuditLog.action,
      ids_json: adminAuditLog.ids_json,
      created_at: adminAuditLog.created_at,
      actor_name: sql<string | null>`trim(${users.first_name} || ' ' || ${users.last_name})`,
      actor_email: users.email,
    })
    .from(adminAuditLog)
    .leftJoin(users, eq(users.id, adminAuditLog.actor_id))
    .orderBy(desc(adminAuditLog.id))
    .limit(limit)
    .offset(offset);

  const data = rows.map((row): AdminAuditLogEntry => {
    let ids: number[] = [];

    try {
      const parsed =
        typeof row.ids_json === 'string' ? (JSON.parse(row.ids_json) as unknown) : row.ids_json;
      if (Array.isArray(parsed)) {
        ids = parsed.map(Number).filter(Number.isFinite);
      }
    } catch {
      // malformed row: surface it as an empty id list rather than failing the page
    }

    return {
      id: Number(row.id),
      actor_id: Number(row.actor_id),
      actor_name: row.actor_name ?? null,
      actor_email: row.actor_email ?? null,
      entity: row.entity,
      action: row.action,
      ids,
      created_at: row.created_at,
    };
  });

  return { data, meta: { total: Number(totalRow?.total ?? data.length), limit, offset } };
}

export async function insertAdminAuditLog(
  db: Database,
  actorId: number,
  entity: string,
  ids: number[],
  action: string
): Promise<void> {
  try {
    await db.insert(adminAuditLog).values({
      actor_id: actorId,
      entity,
      ids_json: ids,
      action,
    });
  } catch {
    // audit table may not exist in older test dbs without migration - best effort
  }
}
