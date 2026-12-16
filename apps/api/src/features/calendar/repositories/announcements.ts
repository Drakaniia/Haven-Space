import { and, asc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';

import { announcementProperties, announcements, properties, type Database } from '../../../db';
import { toDateOnly } from '../../payments/repositories/helpers';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { manilaMidnight } from './helpers';
import { LINKS } from './types';
import type { CalendarQuery } from './types';
import type { CalendarEvent } from '@haven-space/contracts/calendar';

async function canAccessProperty(
  db: Database,
  landlordId: number,
  propertyId: number
): Promise<boolean> {
  const [row] = await db
    .select({ id: properties.id })
    .from(properties)
    .where(
      and(
        eq(properties.id, propertyId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  return Boolean(row);
}

export async function listAnnouncementEvents(
  db: Database,
  landlordId: number,
  query: CalendarQuery,
  today: string
): Promise<CalendarEvent[]> {
  if (query.propertyId && !(await canAccessProperty(db, landlordId, query.propertyId))) {
    return [];
  }

  const manageable = sql`(
    ${announcements.landlord_id} = ${landlordId}
    OR EXISTS (
      SELECT 1
      FROM announcement_properties ap
      JOIN properties p ON ap.property_id = p.id
      WHERE ap.announcement_id = ${announcements.id}
        AND p.deleted_at IS NULL
        AND ${accessiblePropertyCondition(landlordId, 'p')}
    )
    OR (
      NOT EXISTS (
        SELECT 1
        FROM announcement_properties ap_any
        WHERE ap_any.announcement_id = ${announcements.id}
      )
      AND EXISTS (
        SELECT 1
        FROM properties p_global
        WHERE p_global.landlord_id = ${announcements.landlord_id}
          AND p_global.deleted_at IS NULL
          AND ${accessiblePropertyCondition(landlordId, 'p_global')}
      )
    )
  )`;

  const rows = await db
    .select({
      id: announcements.id,
      title: announcements.title,
      publish_date: announcements.publish_date,
    })
    .from(announcements)
    .where(
      and(
        isNull(announcements.deleted_at),
        gte(announcements.publish_date, query.from),
        lt(announcements.publish_date, query.to),
        manageable
      )
    )
    .orderBy(asc(announcements.publish_date), asc(announcements.id));

  if (rows.length === 0) {
    return [];
  }

  const announcementIds = rows.map(row => Number(row.id));
  const targetRows = await db
    .select({
      announcement_id: announcementProperties.announcement_id,
      id: properties.id,
      title: properties.title,
    })
    .from(announcementProperties)
    .innerJoin(properties, eq(announcementProperties.property_id, properties.id))
    .where(
      and(
        inArray(announcementProperties.announcement_id, announcementIds),
        isNull(properties.deleted_at)
      )
    )
    .orderBy(asc(properties.title), asc(properties.id));

  const targets = new Map<number, Array<{ id: number; title: string }>>();
  for (const row of targetRows) {
    const annId = Number(row.announcement_id);
    const list = targets.get(annId) ?? [];
    list.push({ id: Number(row.id), title: row.title });
    targets.set(annId, list);
  }

  const events: CalendarEvent[] = [];

  for (const row of rows) {
    const publishDate = toDateOnly(row.publish_date);
    const rowTargets = targets.get(Number(row.id)) ?? [];

    // A property filter keeps announcements aimed at that property, plus the
    // "all my properties" ones that have no target rows at all.
    if (query.propertyId && rowTargets.length > 0) {
      const matches = rowTargets.some(target => Number(target.id) === query.propertyId);

      if (!matches) {
        continue;
      }
    }

    const firstTarget = rowTargets[0];
    const scheduled = publishDate > today;

    events.push({
      id: `announcement:${Number(row.id)}:announcement_publish`,
      type: 'announcement_publish',
      family: 'content',
      date: publishDate,
      occurred_at: manilaMidnight(publishDate),
      subject: row.title,
      // A future publish date is a plan, not a record (D9).
      status: scheduled ? 'submitted' : 'published',
      approximate: false,
      amount: null,
      late_fee: null,
      charge_type: null,
      description: rowTargets.length > 0 ? 'Targeted announcement' : 'All properties',
      period_start: null,
      period_end: null,
      reference_number: null,
      boarder: null,
      room: null,
      property: firstTarget ? { id: Number(firstTarget.id), name: firstTarget.title } : null,
      link: LINKS.announcement_publish,
      application_id: null,
      leave_request: null,
    });
  }

  return events;
}
