import { and, asc, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import {
  announcementProperties,
  announcements,
  applications,
  payments,
  properties,
  propertyAccess,
  propertyInvitations,
  rooms,
  users,
  type Database,
} from '../../../db';
import { requireInsertedId } from './helpers.js';
import type {
  AuthorizedLandlordRow,
  GrantPropertyAccessInput,
  InviteeLandlordRow,
  LandlordCreatedDataCounts,
  PropertyAccessOverviewRow,
  PropertyAccessRow,
  PropertyForAccessRow,
} from './types.js';

export async function findActiveAccess(
  db: Database,
  propertyId: number,
  landlordId: number
): Promise<PropertyAccessRow | null> {
  const [row] = await db
    .select()
    .from(propertyAccess)
    .where(
      and(
        eq(propertyAccess.property_id, propertyId),
        eq(propertyAccess.landlord_id, landlordId),
        isNull(propertyAccess.removed_at)
      )
    )
    .limit(1);

  return row ?? null;
}

export async function findInviteeLandlord(
  db: Database,
  inviteeId: number
): Promise<InviteeLandlordRow | null> {
  const [row] = await db
    .select({
      id: users.id,
      first_name: users.first_name,
      last_name: users.last_name,
      email: users.email,
      role: users.role,
      is_verified: users.is_verified,
      account_status: users.account_status,
    })
    .from(users)
    .where(and(eq(users.id, inviteeId), eq(users.role, 'landlord'), isNull(users.deleted_at)))
    .limit(1);

  return row ?? null;
}

export async function findPropertyForAccess(
  db: Database,
  propertyId: number
): Promise<PropertyForAccessRow | null> {
  const [row] = await db
    .select({
      id: properties.id,
      title: properties.title,
      landlord_id: properties.landlord_id,
    })
    .from(properties)
    .where(and(eq(properties.id, propertyId), isNull(properties.deleted_at)))
    .limit(1);

  return row ?? null;
}

export async function listAuthorizedLandlords(
  db: Database,
  propertyId: number
): Promise<AuthorizedLandlordRow[]> {
  return await db
    .select({
      id: propertyAccess.id,
      landlord_id: propertyAccess.landlord_id,
      granted_by: propertyAccess.granted_by,
      granted_at: propertyAccess.granted_at,
      first_name: users.first_name,
      last_name: users.last_name,
      email: users.email,
    })
    .from(propertyAccess)
    .innerJoin(users, eq(propertyAccess.landlord_id, users.id))
    .where(and(eq(propertyAccess.property_id, propertyId), isNull(propertyAccess.removed_at)))
    .orderBy(asc(propertyAccess.granted_at));
}

export async function listAccessiblePropertyIds(
  db: Database,
  landlordId: number
): Promise<number[]> {
  const rows = await db
    .select({ property_id: propertyAccess.property_id })
    .from(propertyAccess)
    .where(and(eq(propertyAccess.landlord_id, landlordId), isNull(propertyAccess.removed_at)));

  return rows.map(row => Number(row.property_id));
}

export async function listPropertyAccessOverview(
  db: Database
): Promise<PropertyAccessOverviewRow[]> {
  return await db
    .select({
      property_id: properties.id,
      property_title: properties.title,
      owner_id: properties.landlord_id,
      owner_first_name: users.first_name,
      owner_last_name: users.last_name,
      owner_email: users.email,
    })
    .from(properties)
    .innerJoin(users, eq(properties.landlord_id, users.id))
    .where(isNull(properties.deleted_at))
    .orderBy(desc(properties.created_at));
}

export async function grantPropertyAccess(
  db: Database,
  input: GrantPropertyAccessInput
): Promise<number> {
  const [row] = await db
    .insert(propertyAccess)
    .values({
      property_id: input.propertyId,
      landlord_id: input.landlordId,
      granted_by: input.grantedBy,
      invitation_id: input.invitationId,
    })
    .returning({ id: propertyAccess.id });

  return requireInsertedId(row, 'Property access');
}

export async function removePropertyAccess(
  db: Database,
  propertyId: number,
  landlordId: number,
  removedBy: number
): Promise<number> {
  const rows = await db
    .update(propertyAccess)
    .set({
      removed_at: sql`CURRENT_TIMESTAMP`,
      removed_by: removedBy,
    })
    .where(
      and(
        eq(propertyAccess.property_id, propertyId),
        eq(propertyAccess.landlord_id, landlordId),
        isNull(propertyAccess.removed_at)
      )
    )
    .returning({ id: propertyAccess.id });

  return rows.length;
}

export async function countLandlordCreatedData(
  db: Database,
  propertyId: number,
  landlordId: number
): Promise<LandlordCreatedDataCounts> {
  const [[roomRow], [tenantRow], [paymentRow], [announcementRow]] = await Promise.all([
    db
      .select({ count: count() })
      .from(rooms)
      .where(
        and(
          eq(rooms.property_id, propertyId),
          eq(rooms.landlord_id, landlordId),
          isNull(rooms.deleted_at)
        )
      ),
    db
      .select({ count: count() })
      .from(applications)
      .innerJoin(rooms, eq(applications.room_id, rooms.id))
      .where(
        and(
          eq(rooms.property_id, propertyId),
          eq(applications.landlord_id, landlordId),
          inArray(applications.status, ['accepted', 'confirmed']),
          isNull(applications.deleted_at)
        )
      ),
    db
      .select({ count: count() })
      .from(payments)
      .where(and(eq(payments.property_id, propertyId), eq(payments.landlord_id, landlordId))),
    db
      .select({ count: count() })
      .from(announcements)
      .innerJoin(
        announcementProperties,
        eq(announcements.id, announcementProperties.announcement_id)
      )
      .where(
        and(
          eq(announcementProperties.property_id, propertyId),
          eq(announcements.landlord_id, landlordId),
          isNull(announcements.deleted_at)
        )
      ),
  ]);

  return {
    rooms: Number(roomRow?.count ?? 0),
    tenants: Number(tenantRow?.count ?? 0),
    payments: Number(paymentRow?.count ?? 0),
    announcements: Number(announcementRow?.count ?? 0),
  };
}

export async function revokeAllForLandlord(
  db: Database,
  landlordId: number,
  actedBy: number
): Promise<void> {
  await db
    .update(propertyInvitations)
    .set({
      status: 'revoked',
      revoked_at: sql`CURRENT_TIMESTAMP`,
      revoked_by: actedBy,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(propertyInvitations.invitee_id, landlordId),
        eq(propertyInvitations.status, 'pending'),
        isNull(propertyInvitations.deleted_at)
      )
    );

  await db
    .update(propertyAccess)
    .set({
      removed_at: sql`CURRENT_TIMESTAMP`,
      removed_by: actedBy,
    })
    .where(and(eq(propertyAccess.landlord_id, landlordId), isNull(propertyAccess.removed_at)));
}

export async function revokeAllForProperty(
  db: Database,
  propertyId: number,
  actedBy: number
): Promise<void> {
  await db
    .update(propertyInvitations)
    .set({
      status: 'revoked',
      revoked_at: sql`CURRENT_TIMESTAMP`,
      revoked_by: actedBy,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(propertyInvitations.property_id, propertyId),
        eq(propertyInvitations.status, 'pending'),
        isNull(propertyInvitations.deleted_at)
      )
    );

  await db
    .update(propertyAccess)
    .set({
      removed_at: sql`CURRENT_TIMESTAMP`,
      removed_by: actedBy,
    })
    .where(and(eq(propertyAccess.property_id, propertyId), isNull(propertyAccess.removed_at)));
}
