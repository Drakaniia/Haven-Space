import type { MaintenancePriority, MaintenanceStatus } from '@haven-space/contracts/maintenance';
import { and, eq, isNull, sql } from 'drizzle-orm';

import {
  applications,
  maintenanceComments,
  maintenancePhotos,
  maintenanceRequests as mr,
  maintenanceStatusEvents,
  properties,
  propertyAccess,
  rooms,
  users,
  type Database,
} from '../../../db';
import { HttpError } from '../../../lib/http';

export interface StoredPhoto {
  url: string;
  key: string;
  name: string;
}

export interface Actor {
  id: number;
  name: string;
  role: 'boarder' | 'landlord';
}

export async function findActor(db: Database, id: number, role: Actor['role']): Promise<Actor> {
  const [row] = await db
    .select({ first: users.first_name, last: users.last_name })
    .from(users)
    .where(eq(users.id, id));

  return { id, role, name: `${row?.first ?? ''} ${row?.last ?? ''}`.trim() || 'User' };
}

/** The boarder's confirmed, current tenancy (latest first). */
export async function findActiveTenancy(db: Database, boarderId: number) {
  const [row] = await db
    .select({ id: applications.id, room_id: rooms.id, property_id: rooms.property_id })
    .from(applications)
    .innerJoin(rooms, eq(rooms.id, applications.room_id))
    .where(
      and(
        eq(applications.boarder_id, boarderId),
        eq(applications.status, 'confirmed'),
        isNull(applications.deleted_at)
      )
    )
    .orderBy(sql`${applications.id} DESC`)
    .limit(1);

  return row ?? null;
}

/** Owner plus co-managers with active access: everyone who handles a property's requests. */
export async function propertyManagerIds(db: Database, propertyId: number): Promise<number[]> {
  const [owner] = await db
    .select({ id: properties.landlord_id })
    .from(properties)
    .where(eq(properties.id, propertyId));
  const shared = await db
    .select({ id: propertyAccess.landlord_id })
    .from(propertyAccess)
    .where(and(eq(propertyAccess.property_id, propertyId), isNull(propertyAccess.removed_at)));

  return [...new Set([owner?.id, ...shared.map(r => r.id)].filter((v): v is number => !!v))];
}

export interface NewRequest {
  boarder: Actor;
  tenancyId: number;
  propertyId: number;
  roomId: number | null;
  title: string;
  category: string;
  categoryOther: string | null;
  location: string;
  locationDetail: string | null;
  description: string;
  priority: MaintenancePriority;
}

export async function createRequest(
  db: Database,
  input: NewRequest,
  photos: StoredPhoto[]
): Promise<number> {
  return await db.transaction(async tx => {
    const [row] = await tx
      .insert(mr)
      .values({
        boarder_id: input.boarder.id,
        boarder_name: input.boarder.name,
        tenancy_id: input.tenancyId,
        property_id: input.propertyId,
        room_id: input.roomId,
        title: input.title,
        category: input.category,
        category_other: input.categoryOther,
        location: input.location,
        location_detail: input.locationDetail,
        description: input.description,
        priority: input.priority,
      })
      .returning({ id: mr.id });

    await insertPhotos(tx as unknown as Database, row.id, null, photos);
    await tx.insert(maintenanceStatusEvents).values({
      request_id: row.id,
      from_status: null,
      to_status: 'submitted',
      actor_id: input.boarder.id,
      actor_name: input.boarder.name,
    });

    return row.id;
  });
}

async function insertPhotos(
  db: Database,
  requestId: number,
  commentId: number | null,
  photos: StoredPhoto[]
): Promise<void> {
  if (photos.length === 0) return;

  await db.insert(maintenancePhotos).values(
    photos.map(p => ({
      request_id: requestId,
      comment_id: commentId,
      file_url: p.url,
      file_key: p.key,
      file_name: p.name,
    }))
  );
}

export async function addComment(
  db: Database,
  requestId: number,
  author: Actor,
  body: string,
  photos: StoredPhoto[]
): Promise<void> {
  await db.transaction(async tx => {
    const [comment] = await tx
      .insert(maintenanceComments)
      .values({
        request_id: requestId,
        author_id: author.id,
        author_name: author.name,
        author_role: author.role,
        body,
      })
      .returning({ id: maintenanceComments.id });

    await insertPhotos(tx as unknown as Database, requestId, comment.id, photos);
    await tx
      .update(mr)
      .set({ updated_at: sql`now()` })
      .where(eq(mr.id, requestId));
  });
}

/**
 * Moves a request `from` -> `to` atomically; the status guard in the UPDATE makes a
 * concurrent change lose with 409 instead of recording an impossible history.
 */
export async function applyStatus(
  db: Database,
  requestId: number,
  actor: Actor,
  from: MaintenanceStatus,
  to: MaintenanceStatus,
  note: string | null
): Promise<void> {
  await db.transaction(async tx => {
    const updated = await tx
      .update(mr)
      .set({
        status: to,
        updated_at: sql`now()`,
        ...(to === 'resolved' ? { resolved_at: sql`now()`, resolution_note: note } : {}),
        ...(to === 'rejected' ? { rejection_reason: note } : {}),
      })
      .where(and(eq(mr.id, requestId), eq(mr.status, from)))
      .returning({ id: mr.id });

    if (updated.length === 0) {
      throw new HttpError(409, 'Request status changed, refresh and try again', {
        code: 'maintenance_conflict',
      });
    }

    await tx.insert(maintenanceStatusEvents).values({
      request_id: requestId,
      from_status: from,
      to_status: to,
      note,
      actor_id: actor.id,
      actor_name: actor.name,
    });
  });
}
