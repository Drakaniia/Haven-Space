import { and, eq, isNull, sql } from 'drizzle-orm';

import { announcementProperties, announcements, notifications, type Database } from '../../../db';
import { mutedRecipientIds } from '../../account/repositories/notification-preferences';
import { manageableAnnouncementCondition } from './announcements';

export interface AnnouncementInput {
  landlordId: number;
  title: string;
  description: string;
  category: string;
  priority: string;
  publishDate: string;
}

function requireInsertedId(row: { id: number } | undefined, label: string): number {
  const id = Number(row?.id);

  if (!Number.isFinite(id) || id <= 0) {
    throw new Error(`${label} insert did not return an ID`);
  }

  return id;
}

export async function createAnnouncement(db: Database, input: AnnouncementInput): Promise<number> {
  const [inserted] = await db
    .insert(announcements)
    .values({
      landlord_id: input.landlordId,
      title: input.title,
      description: input.description,
      category: input.category,
      priority: input.priority,
      publish_date: input.publishDate,
    })
    .returning({ id: announcements.id });

  return requireInsertedId(inserted, 'Announcement');
}

export async function updateAnnouncement(
  db: Database,
  announcementId: number,
  input: AnnouncementInput
): Promise<void> {
  await db
    .update(announcements)
    .set({
      title: input.title,
      description: input.description,
      category: input.category,
      priority: input.priority,
      publish_date: input.publishDate,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(announcements.id, announcementId),
        isNull(announcements.deleted_at),
        manageableAnnouncementCondition(input.landlordId)
      )
    );
}

export async function replaceAnnouncementTargets(
  db: Database,
  announcementId: number,
  propertyIds: number[]
): Promise<void> {
  await db
    .delete(announcementProperties)
    .where(eq(announcementProperties.announcement_id, announcementId));

  if (propertyIds.length === 0) {
    return;
  }

  await db
    .insert(announcementProperties)
    .values(propertyIds.map(property_id => ({ announcement_id: announcementId, property_id })))
    .onConflictDoNothing();
}

export async function softDeleteAnnouncement(
  db: Database,
  announcementId: number,
  landlordId: number
): Promise<number> {
  const rows = await db
    .update(announcements)
    .set({
      deleted_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(announcements.id, announcementId),
        isNull(announcements.deleted_at),
        manageableAnnouncementCondition(landlordId)
      )
    )
    .returning({ id: announcements.id });

  return rows.length;
}

export async function incrementAnnouncementView(
  db: Database,
  announcementId: number
): Promise<void> {
  await db
    .update(announcements)
    .set({
      view_count: sql`${announcements.view_count} + 1`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(announcements.id, announcementId));
}

export async function createAnnouncementNotifications(
  db: Database,
  boarderIds: number[],
  announcementId: number,
  landlordId: number,
  title: string
): Promise<void> {
  if (boarderIds.length === 0) {
    return;
  }

  const metadata = { announcement_id: announcementId, landlord_id: landlordId };
  // One query for the whole fan-out: muting is per user and the defaults (row
  // absent) are announcements-on (spec `settings-signin-method` §7.3).
  const muted = await mutedRecipientIds(db, boarderIds, 'announcements');

  const recipients = boarderIds.filter(boarderId => !muted.has(Number(boarderId)));
  if (recipients.length === 0) {
    return;
  }

  await db.insert(notifications).values(
    recipients.map(boarderId => ({
      user_id: boarderId,
      type: 'announcement',
      title: 'New Announcement',
      message: title,
      metadata,
    }))
  );
}
