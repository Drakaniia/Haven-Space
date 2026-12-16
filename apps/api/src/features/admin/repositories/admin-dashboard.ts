import { and, count, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type {
  AdminApplicationRow,
  AdminApplicationStats,
  AdminPropertyRow,
  AdminSummary,
  AdminUserRow,
} from '@haven-space/contracts/admin';

import {
  addresses,
  applications,
  platformSettings,
  properties,
  rooms,
  users,
  type Database,
} from '../../../db';
import { listPropertyCoverPhotos } from '../../landlord/repositories/landlord-properties/properties-photos.js';

function toNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number(value ?? 0) || 0;
}

export function normalizeLimit(value: string | undefined, fallback = 40, max = 100): number {
  const parsed = Number.parseInt(value ?? '', 10);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }

  return Math.min(parsed, max);
}

export function normalizeOffset(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export async function getAdminSummary(db: Database): Promise<AdminSummary> {
  const [userCounts] = await db
    .select({
      total: count(),
      boarder: sql<number>`COALESCE(SUM(CASE WHEN ${users.role} = 'boarder' THEN 1 ELSE 0 END), 0)`,
      landlord: sql<number>`COALESCE(SUM(CASE WHEN ${users.role} = 'landlord' THEN 1 ELSE 0 END), 0)`,
      admin: sql<number>`COALESCE(SUM(CASE WHEN ${users.role} = 'admin' THEN 1 ELSE 0 END), 0)`,
    })
    .from(users)
    .where(isNull(users.deleted_at));

  const [pendingLandlords] = await db
    .select({ pending: count() })
    .from(users)
    .where(and(eq(users.role, 'landlord'), eq(users.is_verified, false), isNull(users.deleted_at)));

  const [propertyCounts] = await db
    .select({
      total: count(),
      pending_moderation: sql<number>`COALESCE(SUM(CASE WHEN ${properties.listing_moderation_status} = 'pending_review' THEN 1 ELSE 0 END), 0)`,
    })
    .from(properties)
    .where(isNull(properties.deleted_at));

  const [applicationCounts] = await db
    .select({ total: count() })
    .from(applications)
    .where(isNull(applications.deleted_at));

  const [platformFee] = await db
    .select({ setting_value: platformSettings.setting_value })
    .from(platformSettings)
    .where(eq(platformSettings.setting_key, 'platform_fee_percent'))
    .limit(1);

  return {
    counts: {
      users_total: toNumber(userCounts?.total),
      users_boarder: toNumber(userCounts?.boarder),
      users_landlord: toNumber(userCounts?.landlord),
      users_admin: toNumber(userCounts?.admin),
      landlords_pending_verification: toNumber(pendingLandlords?.pending),
      properties_total: toNumber(propertyCounts?.total),
      properties_pending_moderation: toNumber(propertyCounts?.pending_moderation),
      applications_total: toNumber(applicationCounts?.total),
    },
    revenue: {
      platform_fee_percent: toNumber(platformFee?.setting_value ?? '5.00'),
      currency: 'PHP',
      note: 'Platform fee is charged on each successful booking.',
    },
  };
}

export async function listAdminUsers(
  db: Database,
  input: { limit?: string; offset?: string; query?: string; role?: string }
): Promise<{ data: AdminUserRow[]; meta: { total: number; limit: number; offset: number } }> {
  const limit = normalizeLimit(input.limit);
  const offset = normalizeOffset(input.offset);
  const conditions: SQL[] = [isNull(users.deleted_at)];

  if (input.query?.trim()) {
    const term = `%${input.query.trim()}%`;
    const match = or(
      ilike(users.first_name, term),
      ilike(users.last_name, term),
      ilike(users.email, term)
    );
    if (match) {
      conditions.push(match);
    }
  }

  if (input.role?.trim()) {
    conditions.push(eq(users.role, input.role.trim()));
  }

  const where = and(...conditions);

  const [totalRow] = await db.select({ total: count() }).from(users).where(where);

  const rows = await db
    .select({
      id: users.id,
      first_name: users.first_name,
      last_name: users.last_name,
      email: users.email,
      role: users.role,
      is_verified: users.is_verified,
      account_status: users.account_status,
      created_at: users.created_at,
    })
    .from(users)
    .where(where)
    .orderBy(desc(users.created_at))
    .limit(limit)
    .offset(offset);

  return {
    data: rows.map(row => ({
      ...row,
      is_verified: row.is_verified ? 1 : 0,
    })),
    meta: {
      total: toNumber(totalRow?.total),
      limit,
      offset,
    },
  };
}

export async function updateAdminUserStatus(
  db: Database,
  userId: number,
  accountStatus: string
): Promise<number> {
  const updated = await db
    .update(users)
    .set({
      account_status: accountStatus,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(users.id, userId), isNull(users.deleted_at)))
    .returning({ id: users.id });

  return updated.length;
}

export async function listAdminProperties(
  db: Database,
  moderationStatus: string | null
): Promise<AdminPropertyRow[]> {
  // The card facts (rooms, occupancy, revenue, address, created date) and the
  // batched cover-photo lookup are `landlord-properties-card-layout` D21; the
  // added keys are purely additive for existing consumers.
  const conditions: SQL[] = [isNull(properties.deleted_at)];

  if (moderationStatus !== null) {
    conditions.push(eq(properties.listing_moderation_status, moderationStatus));
  }

  const rows = await db
    .select({
      id: properties.id,
      title: properties.title,
      price: properties.price,
      listing_moderation_status: properties.listing_moderation_status,
      created_at: properties.created_at,
      address: addresses.address_line_1,
      city: addresses.city,
      province: addresses.province,
      landlord_first: users.first_name,
      landlord_last: users.last_name,
      landlord_email: users.email,
      rooms_count: sql<number>`COUNT(DISTINCT ${rooms.id})`,
      occupied_rooms: sql<number>`COALESCE(SUM(CASE WHEN ${rooms.status} = 'occupied' THEN 1 ELSE 0 END), 0)`,
      monthly_revenue: sql<number>`COALESCE(SUM(CASE WHEN ${rooms.status} = 'occupied' THEN ${rooms.price} ELSE 0 END), 0)`,
    })
    .from(properties)
    .innerJoin(users, eq(properties.landlord_id, users.id))
    .leftJoin(addresses, eq(properties.address_id, addresses.id))
    .leftJoin(rooms, and(eq(properties.id, rooms.property_id), isNull(rooms.deleted_at)))
    .where(and(...conditions))
    .groupBy(properties.id, addresses.id, users.id)
    .orderBy(desc(properties.created_at))
    .limit(100);

  const covers = await listPropertyCoverPhotos(
    db,
    rows.map(property => Number(property.id))
  );

  return rows.map(property => ({
    id: toNumber(property.id),
    title: property.title,
    price: toNumber(property.price),
    listing_moderation_status: property.listing_moderation_status,
    created_at: property.created_at,
    address: property.address ?? null,
    city: property.city ?? null,
    province: property.province ?? null,
    landlord_first: property.landlord_first,
    landlord_last: property.landlord_last,
    landlord_email: property.landlord_email,
    rooms_count: toNumber(property.rooms_count),
    occupied_rooms: toNumber(property.occupied_rooms),
    monthly_revenue: toNumber(property.monthly_revenue),
    cover_photo: covers.get(Number(property.id)) ?? null,
  }));
}

export async function updateAdminPropertyModeration(
  db: Database,
  propertyId: number,
  moderationStatus: string
): Promise<number> {
  const updated = await db
    .update(properties)
    .set({
      listing_moderation_status: moderationStatus,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(properties.id, propertyId), isNull(properties.deleted_at)))
    .returning({ id: properties.id });

  return updated.length;
}

export async function getAdminApplications(db: Database): Promise<{
  stats: AdminApplicationStats;
  applications: AdminApplicationRow[];
}> {
  const [statsRow] = await db
    .select({
      total: count(),
      pending: sql<number>`COALESCE(SUM(CASE WHEN ${applications.status} = 'pending' THEN 1 ELSE 0 END), 0)`,
      approved: sql<number>`COALESCE(SUM(CASE WHEN ${applications.status} IN ('approved', 'accepted', 'confirmed') THEN 1 ELSE 0 END), 0)`,
      rejected: sql<number>`COALESCE(SUM(CASE WHEN ${applications.status} = 'rejected' THEN 1 ELSE 0 END), 0)`,
    })
    .from(applications)
    .where(isNull(applications.deleted_at));

  const byStatusRows = await db
    .select({
      status: applications.status,
      count: count(),
    })
    .from(applications)
    .where(isNull(applications.deleted_at))
    .groupBy(applications.status);

  const boarderUsers = alias(users, 'bf');
  const landlordUsers = alias(users, 'lf');

  const applicationRows = await db
    .select({
      id: applications.id,
      status: applications.status,
      created_at: applications.created_at,
      boarder_first: boarderUsers.first_name,
      boarder_last: boarderUsers.last_name,
      boarder_email: boarderUsers.email,
      landlord_id: landlordUsers.id,
      landlord_first: landlordUsers.first_name,
      landlord_last: landlordUsers.last_name,
      room_title: rooms.title,
    })
    .from(applications)
    .innerJoin(boarderUsers, eq(applications.boarder_id, boarderUsers.id))
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .innerJoin(landlordUsers, eq(properties.landlord_id, landlordUsers.id))
    .where(isNull(applications.deleted_at))
    .orderBy(desc(applications.created_at))
    .limit(100);

  const total = toNumber(statsRow?.total);
  const processed = toNumber(statsRow?.approved) + toNumber(statsRow?.rejected);
  const byStatus: Record<string, number> = {};

  for (const row of byStatusRows) {
    byStatus[row.status] = toNumber(row.count);
  }

  return {
    stats: {
      total,
      pending: toNumber(statsRow?.pending),
      approved: toNumber(statsRow?.approved),
      rejected: toNumber(statsRow?.rejected),
      processed_rate_percent: total > 0 ? Math.round((processed / total) * 1000) / 10 : 0,
      by_status: byStatus,
    },
    applications: applicationRows,
  };
}

export async function updateAdminApplicationStatus(
  db: Database,
  applicationId: number,
  status: string
): Promise<number> {
  const updated = await db
    .update(applications)
    .set({
      status,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(applications.id, applicationId), isNull(applications.deleted_at)))
    .returning({ id: applications.id });

  return updated.length;
}
