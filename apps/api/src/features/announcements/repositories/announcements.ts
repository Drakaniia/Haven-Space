import { and, asc, desc, eq, inArray, isNull, lte, sql, type SQL } from 'drizzle-orm';

import {
  announcementProperties,
  announcements,
  applications,
  properties,
  rooms,
  users,
  type Database,
} from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';

export interface AnnouncementRow {
  id: number;
  title: string;
  description: string;
  category: string;
  priority: string;
  publish_date: string;
  view_count: number;
  created_at: string;
  updated_at: string;
}

export interface BoarderAnnouncementRow extends AnnouncementRow {
  first_name: string | null;
  last_name: string | null;
}

export interface AnnouncementPropertyRow {
  announcement_id: number;
  id: number;
  title: string;
}

export interface AnnouncementTargetProperty {
  id: number;
  title: string;
}

export interface LandlordAnnouncementItem {
  id: number;
  title: string;
  description: string;
  category: string;
  priority: string;
  publish_date: string;
  view_count: number;
  target_property: string;
  target_properties: AnnouncementTargetProperty[];
  created_at: string;
  updated_at: string;
}

export interface BoarderAnnouncementItem {
  id: number;
  title: string;
  description: string;
  category: string;
  priority: string;
  publish_date: string;
  view_count: number;
  landlord_name: string;
  is_viewed: boolean;
  viewed_at: string | null;
  created_at: string;
}

/**
 * The "can this landlord manage this announcement" predicate: their own
 * announcements, ones targeted at a property they can access, or the global ones
 * belonging to a landlord whose properties they can access.
 *
 * Exported so the calendar aggregates exactly the announcements the
 * announcements page would list for them (spec `landlord-calendar` §3.1).
 */
export function manageableAnnouncementCondition(
  landlordId: number,
  announcementAlias?: string
): SQL {
  const ownerCol = announcementAlias
    ? sql.raw(`${announcementAlias}.landlord_id`)
    : announcements.landlord_id;
  const idCol = announcementAlias ? sql.raw(`${announcementAlias}.id`) : announcements.id;

  return sql`(
    ${ownerCol} = ${landlordId}
    OR EXISTS (
      SELECT 1
      FROM announcement_properties ap
      JOIN properties p ON ap.property_id = p.id
      WHERE ap.announcement_id = ${idCol}
        AND p.deleted_at IS NULL
        AND ${accessiblePropertyCondition(landlordId, 'p')}
    )
    OR (
      NOT EXISTS (
        SELECT 1
        FROM announcement_properties ap_any
        WHERE ap_any.announcement_id = ${idCol}
      )
      AND EXISTS (
        SELECT 1
        FROM properties p_global
        WHERE p_global.landlord_id = ${ownerCol}
          AND p_global.deleted_at IS NULL
          AND ${accessiblePropertyCondition(landlordId, 'p_global')}
      )
    )
  )`;
}

function numeric(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);

  return Number.isFinite(parsed) ? parsed : 0;
}

export function todayDateString(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function formatLandlordAnnouncement(
  row: AnnouncementRow,
  targets: AnnouncementTargetProperty[]
): LandlordAnnouncementItem {
  let targetProperty = 'All Properties';

  if (targets.length === 1) {
    targetProperty = targets[0].title;
  } else if (targets.length > 1) {
    targetProperty = `${targets.length} Properties`;
  }

  return {
    id: Number(row.id),
    title: row.title,
    description: row.description,
    category: row.category,
    priority: row.priority,
    publish_date: row.publish_date,
    view_count: numeric(row.view_count),
    target_property: targetProperty,
    target_properties: targets,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function formatBoarderAnnouncement(row: BoarderAnnouncementRow): BoarderAnnouncementItem {
  const landlordName = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();

  return {
    id: Number(row.id),
    title: row.title,
    description: row.description,
    category: row.category,
    priority: row.priority,
    publish_date: row.publish_date,
    view_count: numeric(row.view_count),
    landlord_name: landlordName,
    is_viewed: false,
    viewed_at: null,
    created_at: row.created_at,
  };
}

export async function listLandlordAnnouncements(
  db: Database,
  landlordId: number
): Promise<AnnouncementRow[]> {
  return await db
    .selectDistinct({
      id: announcements.id,
      title: announcements.title,
      description: announcements.description,
      category: announcements.category,
      priority: announcements.priority,
      publish_date: announcements.publish_date,
      view_count: announcements.view_count,
      created_at: announcements.created_at,
      updated_at: announcements.updated_at,
    })
    .from(announcements)
    .where(and(isNull(announcements.deleted_at), manageableAnnouncementCondition(landlordId)))
    .orderBy(desc(announcements.publish_date), desc(announcements.created_at));
}

export async function listAnnouncementTargets(
  db: Database,
  announcementIds: number[]
): Promise<Map<number, AnnouncementTargetProperty[]>> {
  const targetMap = new Map<number, AnnouncementTargetProperty[]>();

  if (announcementIds.length === 0) {
    return targetMap;
  }

  const rows = await db
    .select({
      announcement_id: announcementProperties.announcement_id,
      id: properties.id,
      title: properties.title,
    })
    .from(announcementProperties)
    .innerJoin(properties, eq(announcementProperties.property_id, properties.id))
    .where(inArray(announcementProperties.announcement_id, announcementIds))
    .orderBy(asc(properties.title));

  for (const row of rows) {
    const announcementId = Number(row.announcement_id);
    const targets = targetMap.get(announcementId) ?? [];
    targets.push({
      id: Number(row.id),
      title: row.title,
    });
    targetMap.set(announcementId, targets);
  }

  return targetMap;
}

export async function listBoarderAnnouncements(
  db: Database,
  boarderId: number
): Promise<BoarderAnnouncementItem[]> {
  const today = todayDateString();

  const rows = await db
    .selectDistinct({
      id: announcements.id,
      title: announcements.title,
      description: announcements.description,
      category: announcements.category,
      priority: announcements.priority,
      publish_date: announcements.publish_date,
      view_count: announcements.view_count,
      created_at: announcements.created_at,
      updated_at: announcements.updated_at,
      first_name: users.first_name,
      last_name: users.last_name,
    })
    .from(announcements)
    .leftJoin(users, eq(announcements.landlord_id, users.id))
    .where(
      and(
        isNull(announcements.deleted_at),
        lte(announcements.publish_date, today),
        sql`${announcements.landlord_id} IN (
          SELECT DISTINCT p.landlord_id
          FROM applications app
          JOIN rooms r ON app.room_id = r.id
          JOIN properties p ON r.property_id = p.id
          WHERE app.boarder_id = ${boarderId}
            AND app.status IN ('accepted', 'confirmed')
            AND app.deleted_at IS NULL
        )`,
        sql`(
          NOT EXISTS (
            SELECT 1
            FROM announcement_properties ap_all
            WHERE ap_all.announcement_id = ${announcements.id}
          )
          OR EXISTS (
            SELECT 1
            FROM announcement_properties ap
            JOIN rooms r ON ap.property_id = r.property_id
            JOIN applications app ON app.room_id = r.id
            WHERE ap.announcement_id = ${announcements.id}
              AND app.boarder_id = ${boarderId}
              AND app.status IN ('accepted', 'confirmed')
              AND app.deleted_at IS NULL
          )
        )`
      )
    )
    .orderBy(desc(announcements.publish_date), desc(announcements.created_at));

  return rows.map(formatBoarderAnnouncement);
}

export async function findLandlordAnnouncement(
  db: Database,
  announcementId: number,
  landlordId: number
): Promise<{ id: number } | null> {
  const [row] = await db
    .select({ id: announcements.id })
    .from(announcements)
    .where(
      and(
        eq(announcements.id, announcementId),
        isNull(announcements.deleted_at),
        manageableAnnouncementCondition(landlordId)
      )
    )
    .limit(1);

  return row ?? null;
}

export async function listAccessiblePropertyIds(
  db: Database,
  landlordId: number,
  propertyIds: number[]
): Promise<number[]> {
  if (propertyIds.length === 0) {
    return [];
  }

  const rows = await db
    .select({ id: properties.id })
    .from(properties)
    .where(
      and(
        isNull(properties.deleted_at),
        inArray(properties.id, propertyIds),
        accessiblePropertyCondition(landlordId)
      )
    );

  return rows.map(row => Number(row.id));
}

export async function listAnnouncementBoarders(
  db: Database,
  landlordId: number,
  propertyIds: number[] | null
): Promise<number[]> {
  const conditions = [
    isNull(properties.deleted_at),
    accessiblePropertyCondition(landlordId),
    inArray(applications.status, ['accepted', 'confirmed']),
    isNull(applications.deleted_at),
  ];

  if (propertyIds && propertyIds.length > 0) {
    conditions.push(inArray(rooms.property_id, propertyIds));
  }

  const rows = await db
    .selectDistinct({ boarder_id: applications.boarder_id })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .where(and(...conditions));

  return rows.map(row => Number(row.boarder_id));
}
