import { inArray, sql, type SQL } from 'drizzle-orm';

import { openDepositSettlements } from '../../deposits/repositories/settlement';
import { applications, users, type Database } from '../../../db';
import { cancelTenancyAmenitiesForApplications } from '../../payments/repositories/amenities';
import { accessiblePropertyCondition } from '../../property-access/repositories';

/**
 * Close any approved leaves whose intended date has arrived or passed.
 *
 * There is no cron for this: the reconciling reads (`/api/landlord/boarders`,
 * `/api/boarder/tenancy`, calendar, dashboard, notifications) run it scoped to
 * the caller before returning data (spec `approve-leave-request` §4.2).
 *
 * A scope is required — an unscoped call would sweep every landlord's tenancies.
 */
export async function finalizeDueLeaveRequests(
  db: Database,
  scope: { landlordId?: number; boarderId?: number }
): Promise<number> {
  if (scope.landlordId === undefined && scope.boarderId === undefined) {
    return 0;
  }

  const conditions: SQL[] = [
    sql`app.leave_request_status = 'approved'`,
    sql`app.status = 'confirmed'`,
    sql`app.deleted_at IS NULL`,
    sql`app.intended_leave_date IS NOT NULL`,
    sql`app.intended_leave_date <= CURRENT_DATE::text`,
  ];

  if (scope.boarderId !== undefined) {
    conditions.push(sql`app.boarder_id = ${scope.boarderId}`);
  }

  if (scope.landlordId !== undefined) {
    conditions.push(accessiblePropertyCondition(scope.landlordId, 'p'));
  }

  const result = await db.execute(sql`
    SELECT app.id AS id, app.boarder_id
    FROM applications app
    JOIN rooms r ON app.room_id = r.id
    JOIN properties p ON r.property_id = p.id
    WHERE ${sql.join(conditions, sql` AND `)}
  `);

  const rows = (result.rows as unknown as { id: number; boarder_id: number }[]) ?? [];

  if (rows.length === 0) {
    return 0;
  }

  const applicationIds = rows.map(row => Number(row.id));
  const boarderIds = [...new Set(rows.map(row => Number(row.boarder_id)))];

  await db
    .update(applications)
    .set({
      status: 'ended',
      deleted_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(inArray(applications.id, applicationIds));

  await db
    .update(users)
    .set({
      boarder_status: 'new',
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(inArray(users.id, boarderIds));

  await cancelTenancyAmenitiesForApplications(db, applicationIds);
  await openDepositSettlements(db, applicationIds);

  return applicationIds.length;
}
