import { and, desc, eq, isNull, sql } from 'drizzle-orm';

import { properties, propertyAccess, propertyInvitations, users, type Database } from '../../../db';
import { requireInsertedId } from './helpers.js';
import type {
  CreatePropertyInvitationInput,
  InvitationListItemRow,
  PendingInvitationRow,
  PropertyInvitationRow,
} from './types.js';

export async function createPropertyInvitation(
  db: Database,
  input: CreatePropertyInvitationInput
): Promise<number> {
  const [row] = await db
    .insert(propertyInvitations)
    .values({
      property_id: input.propertyId,
      invitee_id: input.inviteeId,
      invited_by: input.invitedBy,
      status: 'pending',
    })
    .returning({ id: propertyInvitations.id });

  return requireInsertedId(row, 'Property invitation');
}

export async function findPropertyInvitation(
  db: Database,
  invitationId: number
): Promise<PropertyInvitationRow | null> {
  const [row] = await db
    .select()
    .from(propertyInvitations)
    .where(and(eq(propertyInvitations.id, invitationId), isNull(propertyInvitations.deleted_at)))
    .limit(1);

  return (row as PropertyInvitationRow | undefined) ?? null;
}

export async function findPendingInvitation(
  db: Database,
  propertyId: number,
  inviteeId: number
): Promise<PropertyInvitationRow | null> {
  const [row] = await db
    .select()
    .from(propertyInvitations)
    .where(
      and(
        eq(propertyInvitations.property_id, propertyId),
        eq(propertyInvitations.invitee_id, inviteeId),
        eq(propertyInvitations.status, 'pending'),
        isNull(propertyInvitations.deleted_at)
      )
    )
    .limit(1);

  return (row as PropertyInvitationRow | undefined) ?? null;
}

export async function listInvitationsForInvitee(
  db: Database,
  inviteeId: number
): Promise<InvitationListItemRow[]> {
  return await db
    .select({
      id: propertyInvitations.id,
      property_id: propertyInvitations.property_id,
      status: propertyInvitations.status,
      accepted_at: propertyInvitations.accepted_at,
      rejected_at: propertyInvitations.rejected_at,
      revoked_at: propertyInvitations.revoked_at,
      created_at: propertyInvitations.created_at,
      property_name: properties.title,
      owner_first_name: users.first_name,
      owner_last_name: users.last_name,
      owner_email: users.email,
    })
    .from(propertyInvitations)
    .innerJoin(
      properties,
      and(eq(propertyInvitations.property_id, properties.id), isNull(properties.deleted_at))
    )
    .innerJoin(users, eq(properties.landlord_id, users.id))
    .where(
      and(eq(propertyInvitations.invitee_id, inviteeId), isNull(propertyInvitations.deleted_at))
    )
    .orderBy(desc(propertyInvitations.created_at));
}

export async function listPendingInvitationsForProperty(
  db: Database,
  propertyId: number
): Promise<PendingInvitationRow[]> {
  return await db
    .select({
      id: propertyInvitations.id,
      invitee_id: propertyInvitations.invitee_id,
      invited_by: propertyInvitations.invited_by,
      created_at: propertyInvitations.created_at,
      invitee_first_name: users.first_name,
      invitee_last_name: users.last_name,
      invitee_email: users.email,
    })
    .from(propertyInvitations)
    .innerJoin(users, eq(propertyInvitations.invitee_id, users.id))
    .where(
      and(
        eq(propertyInvitations.property_id, propertyId),
        eq(propertyInvitations.status, 'pending'),
        isNull(propertyInvitations.deleted_at)
      )
    )
    .orderBy(desc(propertyInvitations.created_at));
}

export async function acceptPropertyInvitation(
  db: Database,
  input: { invitationId: number; grantedBy: number }
): Promise<number> {
  const invitation = await findPropertyInvitation(db, input.invitationId);

  if (!invitation) {
    throw new Error('Invitation not found');
  }

  return await db.transaction(async tx => {
    const updated = await tx
      .update(propertyInvitations)
      .set({
        status: 'accepted',
        accepted_at: sql`CURRENT_TIMESTAMP`,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(
        and(
          eq(propertyInvitations.id, input.invitationId),
          eq(propertyInvitations.status, 'pending'),
          isNull(propertyInvitations.deleted_at)
        )
      )
      .returning({ id: propertyInvitations.id });

    if (updated.length === 0) {
      throw new Error('Invitation is not pending');
    }

    const [inserted] = await tx
      .insert(propertyAccess)
      .values({
        property_id: invitation.property_id,
        landlord_id: invitation.invitee_id,
        granted_by: input.grantedBy,
        invitation_id: input.invitationId,
      })
      .returning({ id: propertyAccess.id });

    return requireInsertedId(inserted, 'Property access');
  });
}

export async function rejectPropertyInvitation(
  db: Database,
  invitationId: number
): Promise<number> {
  const rows = await db
    .update(propertyInvitations)
    .set({
      status: 'rejected',
      rejected_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(propertyInvitations.id, invitationId),
        eq(propertyInvitations.status, 'pending'),
        isNull(propertyInvitations.deleted_at)
      )
    )
    .returning({ id: propertyInvitations.id });

  return rows.length;
}

export async function revokePropertyInvitation(
  db: Database,
  invitationId: number,
  revokedBy: number
): Promise<number> {
  const rows = await db
    .update(propertyInvitations)
    .set({
      status: 'revoked',
      revoked_at: sql`CURRENT_TIMESTAMP`,
      revoked_by: revokedBy,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(propertyInvitations.id, invitationId),
        eq(propertyInvitations.status, 'pending'),
        isNull(propertyInvitations.deleted_at)
      )
    )
    .returning({ id: propertyInvitations.id });

  return rows.length;
}
