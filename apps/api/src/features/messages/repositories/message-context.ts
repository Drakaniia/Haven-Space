import { and, eq, inArray, isNull } from 'drizzle-orm';

import { applications, properties, users, type Database } from '../../../db';

export interface MessageUserRow {
  id: number;
  role: string;
  account_status: string;
  first_name: string;
  last_name: string;
  avatar_url: string | null;
}

export interface InquiryPropertyRow {
  id: number;
  title: string;
  landlord_id: number;
}

export async function findMessageUser(
  db: Database,
  userId: number
): Promise<MessageUserRow | null> {
  const [row] = await db
    .select({
      id: users.id,
      role: users.role,
      account_status: users.account_status,
      first_name: users.first_name,
      last_name: users.last_name,
      avatar_url: users.avatar_url,
    })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deleted_at)))
    .limit(1);

  return row ?? null;
}

export async function findInquiryProperty(
  db: Database,
  propertyId: number
): Promise<InquiryPropertyRow | null> {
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

/**
 * Titles for the property chips a thread shows (R15): the thread's origin plus
 * every listing its messages reference, in one round trip.
 */
export async function listPropertyTitles(
  db: Database,
  propertyIds: number[]
): Promise<Array<{ id: number; title: string }>> {
  if (propertyIds.length === 0) {
    return [];
  }

  return await db
    .select({ id: properties.id, title: properties.title })
    .from(properties)
    .where(inArray(properties.id, propertyIds));
}

/**
 * D25: a landlord may only open a thread with a boarder who is already tied to
 * them by an application (which is also how "their tenant" is modelled here).
 */
export async function landlordHasBoarderLink(
  db: Database,
  landlordId: number,
  boarderId: number
): Promise<boolean> {
  const [row] = await db
    .select({ id: applications.id })
    .from(applications)
    .where(
      and(
        eq(applications.landlord_id, landlordId),
        eq(applications.boarder_id, boarderId),
        isNull(applications.deleted_at)
      )
    )
    .limit(1);

  return Boolean(row);
}
