import type {
  MaintenanceComment,
  MaintenanceCounts,
  MaintenanceListQuery,
  MaintenancePhoto,
  MaintenanceRequestDetail,
  MaintenanceRequestSummary,
  MaintenanceStatus,
} from '@haven-space/contracts/maintenance';
import { BOARDER_CANCELLABLE, MAINTENANCE_TRANSITIONS } from '@haven-space/contracts/maintenance';
import { and, asc, desc, eq, gte, ilike, lt, or, sql, type SQL } from 'drizzle-orm';

import {
  maintenanceComments,
  maintenancePhotos,
  maintenanceRequests as mr,
  maintenanceStatusEvents,
  properties,
  rooms,
  type Database,
} from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories/helpers';

export type Viewer = { role: 'boarder' | 'landlord'; userId: number };

const summaryColumns = {
  id: mr.id,
  reference: sql<string>`COALESCE(${mr.reference}, '')`,
  title: mr.title,
  category: mr.category,
  category_other: mr.category_other,
  location: mr.location,
  location_detail: mr.location_detail,
  priority: mr.priority,
  status: mr.status,
  boarder_id: mr.boarder_id,
  boarder_name: mr.boarder_name,
  property_id: mr.property_id,
  property_name: properties.title,
  room_id: mr.room_id,
  room_label: sql<string | null>`COALESCE(${rooms.title}, ${rooms.room_number})`,
  comment_count: sql<number>`(SELECT count(*)::int FROM maintenance_comments mc WHERE mc.request_id = ${mr.id})`,
  created_at: mr.created_at,
  updated_at: mr.updated_at,
  resolved_at: mr.resolved_at,
  description: mr.description,
  resolution_note: mr.resolution_note,
  rejection_reason: mr.rejection_reason,
};

type Row = MaintenanceRequestSummary & {
  description: string;
  resolution_note: string | null;
  rejection_reason: string | null;
};

/** Requests a viewer may see: own for boarders, current property access for landlords. */
function scope(viewer: Viewer): SQL {
  return viewer.role === 'boarder'
    ? eq(mr.boarder_id, viewer.userId)
    : accessiblePropertyCondition(viewer.userId);
}

function baseSelect(db: Database) {
  return db
    .select(summaryColumns)
    .from(mr)
    .innerJoin(properties, eq(properties.id, mr.property_id))
    .leftJoin(rooms, eq(rooms.id, mr.room_id));
}

function summaryOf(row: Row): MaintenanceRequestSummary {
  const { description, resolution_note, rejection_reason, ...summary } = row;
  void description, void resolution_note, void rejection_reason;
  return summary;
}

export async function listRequests(
  db: Database,
  viewer: Viewer,
  query: MaintenanceListQuery = {}
): Promise<MaintenanceRequestSummary[]> {
  const conditions: SQL[] = [scope(viewer)];

  if (query.status) conditions.push(eq(mr.status, query.status));
  if (query.category) conditions.push(eq(mr.category, query.category));
  if (query.priority) conditions.push(eq(mr.priority, query.priority));
  if (query.property_id) conditions.push(eq(mr.property_id, query.property_id));
  if (query.room_id) conditions.push(eq(mr.room_id, query.room_id));
  if (query.from) conditions.push(gte(mr.created_at, query.from));
  if (query.to) conditions.push(lt(mr.created_at, query.to));

  if (query.q) {
    const like = `%${query.q.replace(/[\\%_]/g, m => `\\${m}`)}%`;
    conditions.push(
      or(
        ilike(mr.title, like),
        ilike(mr.reference, like),
        ilike(mr.description, like),
        ilike(mr.boarder_name, like)
      )!
    );
  }

  // Open requests first, urgent before the rest, then newest.
  const rows = await baseSelect(db)
    .where(and(...conditions))
    .orderBy(
      sql`CASE WHEN ${mr.status} IN ('submitted', 'acknowledged', 'in_progress') THEN 0 ELSE 1 END`,
      sql`CASE WHEN ${mr.priority} = 'urgent' THEN 0 ELSE 1 END`,
      desc(mr.created_at),
      desc(mr.id)
    );

  return rows.map(r => summaryOf(r as Row));
}

export async function countRequests(
  db: Database,
  viewer: Viewer,
  propertyId?: number
): Promise<MaintenanceCounts> {
  const rows = await db
    .select({ status: mr.status, count: sql<number>`count(*)::int` })
    .from(mr)
    .innerJoin(properties, eq(properties.id, mr.property_id))
    .where(and(scope(viewer), propertyId ? eq(mr.property_id, propertyId) : undefined))
    .groupBy(mr.status);

  const counts: MaintenanceCounts = {
    total: 0,
    submitted: 0,
    acknowledged: 0,
    in_progress: 0,
    resolved: 0,
    rejected: 0,
    cancelled: 0,
  };

  for (const row of rows) {
    counts[row.status as MaintenanceStatus] = Number(row.count);
    counts.total += Number(row.count);
  }

  return counts;
}

function photoOf(row: typeof maintenancePhotos.$inferSelect): MaintenancePhoto {
  return { id: row.id, url: row.file_url, file_name: row.file_name, comment_id: row.comment_id };
}

export function allowedActionsFor(viewer: Viewer, status: string): MaintenanceStatus[] {
  if (viewer.role === 'boarder') {
    return BOARDER_CANCELLABLE.includes(status as MaintenanceStatus) ? ['cancelled'] : [];
  }

  return MAINTENANCE_TRANSITIONS[status as MaintenanceStatus] ?? [];
}

/** One request in the viewer's scope, or null (callers answer 404 either way). */
export async function findRequestDetail(
  db: Database,
  viewer: Viewer,
  id: number
): Promise<MaintenanceRequestDetail | null> {
  const [row] = await baseSelect(db).where(and(eq(mr.id, id), scope(viewer)));

  if (!row) return null;

  const [photos, comments, events] = await Promise.all([
    db
      .select()
      .from(maintenancePhotos)
      .where(eq(maintenancePhotos.request_id, id))
      .orderBy(asc(maintenancePhotos.id)),
    db
      .select()
      .from(maintenanceComments)
      .where(eq(maintenanceComments.request_id, id))
      .orderBy(asc(maintenanceComments.created_at), asc(maintenanceComments.id)),
    db
      .select()
      .from(maintenanceStatusEvents)
      .where(eq(maintenanceStatusEvents.request_id, id))
      .orderBy(asc(maintenanceStatusEvents.created_at), asc(maintenanceStatusEvents.id)),
  ]);

  return {
    ...(row as Row),
    photos: photos.filter(p => p.comment_id === null).map(photoOf),
    comments: comments.map(
      (c): MaintenanceComment => ({
        id: c.id,
        request_id: c.request_id,
        author_id: c.author_id,
        author_name: c.author_name,
        author_role: c.author_role as MaintenanceComment['author_role'],
        body: c.body,
        photos: photos.filter(p => p.comment_id === c.id).map(photoOf),
        created_at: c.created_at,
      })
    ),
    history: events.map(e => ({
      id: e.id,
      from_status: e.from_status as MaintenanceStatus | null,
      to_status: e.to_status as MaintenanceStatus,
      note: e.note,
      actor_id: e.actor_id,
      actor_name: e.actor_name,
      created_at: e.created_at,
    })),
    allowed_actions: allowedActionsFor(viewer, row.status),
  };
}
