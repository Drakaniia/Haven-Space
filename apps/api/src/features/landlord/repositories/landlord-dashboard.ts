import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

import { applications, properties, rooms, type Database } from '../../../db';
import { buildPaymentAlerts, listChargesForLandlord } from '../../payments/repositories';
import { accessiblePropertyCondition } from '../../property-access/repositories';

export interface LandlordDashboardStats {
  occupancy: {
    rate: number;
    total_rooms: number;
    occupied_rooms: number;
    trend: number;
  };
  revenue: {
    monthly: number;
    currency: 'PHP';
    trend: number;
  };
  renewals: {
    upcoming_count: number;
    period: string;
  };
  payment_alerts: {
    due_soon: number;
    /** The tracker's vocabulary, so the dashboard and the payments page agree (D32). */
    due_today: number;
    in_grace: number;
    overdue: number;
  };
}

interface RoomStatsRow {
  total_rooms: number | null;
  occupied_rooms: number | null;
  monthly_revenue: number | null;
}

interface RenewalsRow {
  upcoming_renewals: number | null;
}

function numeric(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);

  return Number.isFinite(parsed) ? parsed : 0;
}

function occupancyRate(totalRooms: number, occupiedRooms: number): number {
  if (totalRooms <= 0) {
    return 0;
  }

  return Math.round((occupiedRooms / totalRooms) * 1000) / 10;
}

export async function getLandlordDashboardStats(
  db: Database,
  landlordId: number
): Promise<LandlordDashboardStats> {
  const [roomStats] = await db
    .select({
      total_rooms: sql<number>`COUNT(${rooms.id})::int`,
      occupied_rooms: sql<number>`COALESCE(SUM(CASE WHEN ${rooms.status} = 'occupied' OR COALESCE(${rooms.occupied}, 0) > 0 THEN 1 ELSE 0 END), 0)::int`,
      monthly_revenue: sql<number>`COALESCE(SUM(CASE WHEN ${rooms.status} = 'occupied' OR COALESCE(${rooms.occupied}, 0) > 0 THEN ${rooms.price} ELSE 0 END), 0)`,
    })
    .from(rooms)
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .where(
      and(
        isNull(properties.deleted_at),
        isNull(rooms.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    );

  const [renewals] = await db
    .select({
      upcoming_renewals: sql<number>`COUNT(*)::int`,
    })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .where(
      and(
        inArray(applications.status, ['accepted', 'approved', 'confirmed']),
        isNull(applications.deleted_at),
        isNull(properties.deleted_at),
        isNull(rooms.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    );

  const totalRooms = numeric(roomStats?.total_rooms);
  const occupiedRooms = numeric(roomStats?.occupied_rooms);

  // Real money movement replaces two literals: `payment_alerts` was hard-coded
  // to zero, and `revenue.monthly` was the sum of occupied room prices rather
  // than anything actually collected (spec `payments-feature` F6/D15).
  const charges = await listChargesForLandlord(db, landlordId, {});
  const alerts = buildPaymentAlerts(charges);

  return {
    occupancy: {
      rate: occupancyRate(totalRooms, occupiedRooms),
      total_rooms: totalRooms,
      occupied_rooms: occupiedRooms,
      trend: 0,
    },
    revenue: {
      monthly: alerts.collected_this_month,
      currency: 'PHP',
      trend: 0,
    },
    renewals: {
      upcoming_count: numeric(renewals?.upcoming_renewals),
      period: 'This month',
    },
    payment_alerts: {
      due_soon: alerts.due_soon,
      due_today: alerts.due_today,
      in_grace: alerts.in_grace,
      overdue: alerts.overdue,
    },
  };
}
