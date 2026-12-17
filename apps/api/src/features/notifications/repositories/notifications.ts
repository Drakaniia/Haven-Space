import { and, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import {
  addresses,
  applications,
  notifications,
  properties,
  rooms,
  users,
  type Database,
} from '../../../db';

export interface NotificationRow {
  id: number;
  user_id: number;
  type: string;
  title: string;
  message: string;
  metadata: unknown;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface FormattedNotification {
  id: number;
  user_id: number;
  type: string;
  title: string;
  message: string;
  metadata: unknown;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface AcceptedApplicationRow {
  application_id: number;
  status: string;
  applied_at: string;
  room_title: string | null;
  room_price: number;
  property_id: number;
  property_name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  landlord_first_name: string;
  landlord_last_name: string;
}

function parseLimit(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 50;
  }

  return Math.min(parsed, 100);
}

function parseOffset(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function roleVisibleTypes(role: string): string[] | null {
  if (role === 'admin') {
    return [];
  }

  if (role === 'landlord') {
    return [
      'new_application',
      'application_accepted',
      'application_rejected',
      'booking_confirmed',
      'property_invitation',
      'property_access_removed',
      'landlord_verification_approved',
      'landlord_verification_rejected',
      'landlord_verification_documents_requested',
      // One row per received message, title only — bodies never enter the bell
      // (spec `messages-feature-review` R9/R10).
      'message',
      // A boarder's payment claim needs the landlord's decision (spec
      // `payments-feature` §8.1).
      'payment_submitted',
      // Paid amenities requests from boarders (spec `paid-amenities` §2).
      'amenity_request',
      'amenity_usage_request',
      // An approved tenant left before the agreed date (spec `leave-now` §4.5).
      'boarder_left_early',
      // Maintenance requests and boarder replies (issue #106).
      'maintenance_new',
      'maintenance_urgent',
      'maintenance_comment',
    ];
  }

  if (role === 'boarder') {
    return [
      'application_accepted',
      'leave_request_approved',
      'announcement',
      'message',
      // Payment reminders and decisions (spec `payments-feature` §8.1).
      'payment_due_soon',
      'payment_overdue',
      'payment_late_fee',
      'payment_verified',
      'payment_rejected',
      'payment_recorded',
      'bill_added',
      // Paid amenities decisions & assignments (spec `paid-amenities` §2).
      'amenity_approved',
      'amenity_assigned',
      'amenity_rejected',
      // Roommate Finder requests, connections and joint rooms (issue #101).
      'roommate_request',
      'roommate_accepted',
      'roommate_rejected',
      'roommate_cancelled',
      'roommate_disconnected',
      'roommate_room_proposal',
      'roommate_room_declined',
      'roommate_applied',
      // Maintenance status changes and landlord replies (issue #106).
      'maintenance_status',
      'maintenance_comment',
    ];
  }

  return null;
}

function parseMetadata(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  return value;
}

export function formatNotification(row: NotificationRow): FormattedNotification {
  return {
    ...row,
    metadata: parseMetadata(row.metadata),
    is_read: Boolean(row.is_read),
  };
}

export async function listNotifications(
  db: Database,
  input: { userId: number; role: string; limit?: string; offset?: string }
): Promise<FormattedNotification[]> {
  const limit = parseLimit(input.limit);
  const offset = parseOffset(input.offset);
  const visibleTypes = roleVisibleTypes(input.role);

  if (visibleTypes?.length === 0) {
    return [];
  }

  const conditions = [eq(notifications.user_id, input.userId), isNull(notifications.deleted_at)];

  if (visibleTypes) {
    conditions.push(inArray(notifications.type, visibleTypes));
  }

  const rows = await db
    .select()
    .from(notifications)
    .where(and(...conditions))
    .orderBy(desc(notifications.created_at))
    .limit(limit)
    .offset(offset);

  return rows.map(formatNotification);
}

export async function countUnreadNotifications(db: Database, userId: number): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(notifications)
    .where(
      and(
        eq(notifications.user_id, userId),
        eq(notifications.is_read, false),
        isNull(notifications.deleted_at)
      )
    );

  return Number(row?.count ?? 0);
}

export async function markNotificationRead(
  db: Database,
  notificationId: number,
  userId: number
): Promise<number> {
  const rows = await db
    .update(notifications)
    .set({
      is_read: true,
      read_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(notifications.id, notificationId),
        eq(notifications.user_id, userId),
        isNull(notifications.deleted_at)
      )
    )
    .returning({ id: notifications.id });

  return rows.length;
}

export async function markAllNotificationsRead(db: Database, userId: number): Promise<number> {
  const rows = await db
    .update(notifications)
    .set({
      is_read: true,
      read_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(notifications.user_id, userId),
        eq(notifications.is_read, false),
        isNull(notifications.deleted_at)
      )
    )
    .returning({ id: notifications.id });

  return rows.length;
}

export async function deleteNotification(
  db: Database,
  notificationId: number,
  userId: number
): Promise<number> {
  const rows = await db
    .update(notifications)
    .set({
      deleted_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(notifications.id, notificationId),
        eq(notifications.user_id, userId),
        isNull(notifications.deleted_at)
      )
    )
    .returning({ id: notifications.id });

  return rows.length;
}

export async function listAcceptedApplications(
  db: Database,
  boarderId: number
): Promise<AcceptedApplicationRow[]> {
  return db
    .select({
      application_id: applications.id,
      status: applications.status,
      applied_at: applications.created_at,
      room_title: rooms.title,
      room_price: rooms.price,
      property_id: properties.id,
      property_name: properties.title,
      address: addresses.address_line_1,
      latitude: addresses.latitude,
      longitude: addresses.longitude,
      landlord_first_name: users.first_name,
      landlord_last_name: users.last_name,
    })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .leftJoin(addresses, eq(properties.address_id, addresses.id))
    .innerJoin(users, eq(applications.landlord_id, users.id))
    .where(
      and(
        eq(applications.boarder_id, boarderId),
        eq(applications.status, 'accepted'),
        isNull(applications.deleted_at)
      )
    )
    .orderBy(desc(applications.created_at));
}

export async function getAcceptedApplicationStatus(
  db: Database,
  boarderId: number
): Promise<{ has_accepted: boolean; property_ids: number[] }> {
  const rows = await db
    .selectDistinct({ property_id: rooms.property_id })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .where(
      and(
        eq(applications.boarder_id, boarderId),
        eq(applications.status, 'accepted'),
        isNull(applications.deleted_at)
      )
    );
  const propertyIds = rows.map(row => Number(row.property_id)).filter(Number.isFinite);

  return {
    has_accepted: propertyIds.length > 0,
    property_ids: propertyIds,
  };
}
