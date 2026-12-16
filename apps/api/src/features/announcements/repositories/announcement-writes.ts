import { mutedRecipientIds } from '../../account/repositories/notification-preferences';
import { manageableAnnouncementClause } from './announcements';

export interface AnnouncementInput {
  landlordId: number;
  title: string;
  description: string;
  category: string;
  priority: string;
  publishDate: string;
}

function insertedId(result: D1Result, label: string): number {
  const id = Number(result.meta.last_row_id);

  if (!Number.isFinite(id) || id <= 0) {
    throw new Error(`${label} insert did not return an ID`);
  }

  return id;
}

export async function createAnnouncement(
  db: D1Database,
  input: AnnouncementInput
): Promise<number> {
  const result = await db
    .prepare(
      `
        INSERT INTO announcements (landlord_id, title, description, category, priority, publish_date)
        VALUES (?, ?, ?, ?, ?, ?)
      `
    )
    .bind(
      input.landlordId,
      input.title,
      input.description,
      input.category,
      input.priority,
      input.publishDate
    )
    .run();

  return insertedId(result, 'Announcement');
}

export async function updateAnnouncement(
  db: D1Database,
  announcementId: number,
  input: AnnouncementInput
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE announcements
        SET title = ?,
            description = ?,
            category = ?,
            priority = ?,
            publish_date = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND deleted_at IS NULL
          AND ${manageableAnnouncementClause('announcements')}
      `
    )
    .bind(
      input.title,
      input.description,
      input.category,
      input.priority,
      input.publishDate,
      announcementId,
      input.landlordId,
      input.landlordId,
      input.landlordId,
      input.landlordId,
      input.landlordId
    )
    .run();
}

export async function replaceAnnouncementTargets(
  db: D1Database,
  announcementId: number,
  propertyIds: number[]
): Promise<void> {
  await db
    .prepare('DELETE FROM announcement_properties WHERE announcement_id = ?')
    .bind(announcementId)
    .run();

  for (const propertyId of propertyIds) {
    await db
      .prepare(
        `
          INSERT OR IGNORE INTO announcement_properties (announcement_id, property_id)
          VALUES (?, ?)
        `
      )
      .bind(announcementId, propertyId)
      .run();
  }
}

export async function softDeleteAnnouncement(
  db: D1Database,
  announcementId: number,
  landlordId: number
): Promise<number> {
  const result = await db
    .prepare(
      `
        UPDATE announcements
        SET deleted_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND deleted_at IS NULL
          AND ${manageableAnnouncementClause('announcements')}
      `
    )
    .bind(announcementId, landlordId, landlordId, landlordId, landlordId, landlordId)
    .run();

  return Number(result.meta.changes ?? 0);
}

export async function incrementAnnouncementView(
  db: D1Database,
  announcementId: number
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE announcements
        SET view_count = view_count + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(announcementId)
    .run();
}

export async function createAnnouncementNotifications(
  db: D1Database,
  boarderIds: number[],
  announcementId: number,
  landlordId: number,
  title: string
): Promise<void> {
  const metadata = JSON.stringify({ announcement_id: announcementId, landlord_id: landlordId });
  // One query for the whole fan-out: muting is per user and the defaults (row
  // absent) are announcements-on (spec `settings-signin-method` §7.3).
  const muted = await mutedRecipientIds(db, boarderIds, 'announcements');

  for (const boarderId of boarderIds) {
    if (muted.has(Number(boarderId))) {
      continue;
    }

    await db
      .prepare(
        `
          INSERT INTO notifications (user_id, type, title, message, metadata)
          VALUES (?, 'announcement', 'New Announcement', ?, ?)
        `
      )
      .bind(boarderId, title, metadata)
      .run();
  }
}
