import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';

import { notifications, propertyAccess, propertyInvitations, type Database } from '../../../db';
import type { AccessHistoryEvent } from './types.js';

export async function listPropertyAccessHistory(
  db: Database,
  input: { propertyId?: number; landlordId?: number }
): Promise<AccessHistoryEvent[]> {
  const invitationConds: SQL[] = [isNull(propertyInvitations.deleted_at)];
  if (input.propertyId) {
    invitationConds.push(eq(propertyInvitations.property_id, input.propertyId));
  }
  if (input.landlordId) {
    invitationConds.push(eq(propertyInvitations.invitee_id, input.landlordId));
  }

  const invitationRows = await db
    .select({
      id: propertyInvitations.id,
      property_id: propertyInvitations.property_id,
      invitee_id: propertyInvitations.invitee_id,
      invited_by: propertyInvitations.invited_by,
      status: propertyInvitations.status,
      accepted_at: propertyInvitations.accepted_at,
      rejected_at: propertyInvitations.rejected_at,
      revoked_at: propertyInvitations.revoked_at,
      revoked_by: propertyInvitations.revoked_by,
      created_at: propertyInvitations.created_at,
    })
    .from(propertyInvitations)
    .where(and(...invitationConds))
    .orderBy(asc(propertyInvitations.created_at));

  const accessConds: SQL[] = [];
  if (input.propertyId) {
    accessConds.push(eq(propertyAccess.property_id, input.propertyId));
  }
  if (input.landlordId) {
    accessConds.push(eq(propertyAccess.landlord_id, input.landlordId));
  }

  const accessQuery = db
    .select({
      id: propertyAccess.id,
      property_id: propertyAccess.property_id,
      landlord_id: propertyAccess.landlord_id,
      granted_by: propertyAccess.granted_by,
      invitation_id: propertyAccess.invitation_id,
      granted_at: propertyAccess.granted_at,
      removed_at: propertyAccess.removed_at,
      removed_by: propertyAccess.removed_by,
    })
    .from(propertyAccess);

  const accessRows =
    accessConds.length > 0
      ? await accessQuery.where(and(...accessConds)).orderBy(asc(propertyAccess.granted_at))
      : await accessQuery.orderBy(asc(propertyAccess.granted_at));

  const events: AccessHistoryEvent[] = [];

  for (const row of invitationRows) {
    events.push({
      type: 'invitation_sent',
      invitation_id: Number(row.id),
      access_id: null,
      property_id: Number(row.property_id),
      landlord_id: Number(row.invitee_id),
      actor_id: Number(row.invited_by),
      at: row.created_at,
    });

    if (row.accepted_at) {
      events.push({
        type: 'invitation_accepted',
        invitation_id: Number(row.id),
        access_id: null,
        property_id: Number(row.property_id),
        landlord_id: Number(row.invitee_id),
        actor_id: Number(row.invitee_id),
        at: row.accepted_at,
      });
    }

    if (row.rejected_at) {
      events.push({
        type: 'invitation_rejected',
        invitation_id: Number(row.id),
        access_id: null,
        property_id: Number(row.property_id),
        landlord_id: Number(row.invitee_id),
        actor_id: Number(row.invitee_id),
        at: row.rejected_at,
      });
    }

    if (row.revoked_at) {
      events.push({
        type: 'invitation_revoked',
        invitation_id: Number(row.id),
        access_id: null,
        property_id: Number(row.property_id),
        landlord_id: Number(row.invitee_id),
        actor_id: row.revoked_by === null ? null : Number(row.revoked_by),
        at: row.revoked_at,
      });
    }
  }

  for (const row of accessRows) {
    events.push({
      type: 'access_granted',
      invitation_id: row.invitation_id === null ? null : Number(row.invitation_id),
      access_id: Number(row.id),
      property_id: Number(row.property_id),
      landlord_id: Number(row.landlord_id),
      actor_id: Number(row.granted_by),
      at: row.granted_at,
    });

    if (row.removed_at) {
      events.push({
        type: 'access_removed',
        invitation_id: row.invitation_id === null ? null : Number(row.invitation_id),
        access_id: Number(row.id),
        property_id: Number(row.property_id),
        landlord_id: Number(row.landlord_id),
        actor_id: row.removed_by === null ? null : Number(row.removed_by),
        at: row.removed_at,
      });
    }
  }

  return events.sort((left, right) => left.at.localeCompare(right.at));
}

export async function createPropertyInvitationNotification(
  db: Database,
  input: {
    inviteeId: number;
    invitationId: number;
    propertyId: number;
    propertyName: string;
    invitedByName: string;
  }
): Promise<void> {
  await db.insert(notifications).values({
    user_id: input.inviteeId,
    type: 'property_invitation',
    title: 'Property access invitation',
    message: `${input.invitedByName} invited you to manage "${input.propertyName}".`,
    metadata: {
      invitation_id: input.invitationId,
      property_id: input.propertyId,
      property_name: input.propertyName,
      invited_by_name: input.invitedByName,
    },
  });
}

export async function deleteInvitationNotifications(
  db: Database,
  inviteeId: number,
  invitationId: number
): Promise<void> {
  await db
    .update(notifications)
    .set({
      deleted_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(notifications.user_id, inviteeId),
        eq(notifications.type, 'property_invitation'),
        isNull(notifications.deleted_at),
        sql`(${notifications.metadata}->>'invitation_id')::int = ${invitationId}`
      )
    );
}

export async function createPropertyAccessRemovedNotification(
  db: Database,
  input: {
    landlordId: number;
    propertyId: number;
    propertyName: string;
    removedByName?: string;
    reason?: string | null;
  }
): Promise<void> {
  const actor = input.removedByName?.trim() || undefined;
  const reason = input.reason?.trim() || undefined;
  const message = actor
    ? `${actor} removed your access to "${
        input.propertyName
      }". Your rooms, tenants and payments stay with the property.${
        reason ? ` Reason: ${reason}` : ''
      }`
    : `Your access to "${input.propertyName}" has been removed.`;

  await db.insert(notifications).values({
    user_id: input.landlordId,
    type: 'property_access_removed',
    title: 'Access removed',
    message,
    metadata: {
      property_id: input.propertyId,
      property_name: input.propertyName,
      ...(actor ? { removed_by_name: actor } : {}),
      ...(reason ? { reason } : {}),
    },
  });
}
