import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';

import { applications, properties, rooms, users, type Database } from '../../../db';
import { toDateOnly } from '../../payments/repositories/helpers';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { manilaDateOf, partyName, roomLabel, toIsoTimestamp } from './helpers';
import { LINKS } from './types';
import type { CalendarQuery } from './types';
import type { CalendarEvent } from '@haven-space/contracts/calendar';

export async function listEarlyDepartureEvents(
  db: Database,
  landlordId: number,
  query: CalendarQuery
): Promise<CalendarEvent[]> {
  const manilaDeletedDate = sql`to_char(${applications.deleted_at} AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD')`;
  const conditions = [
    eq(applications.status, 'ended'),
    eq(applications.leave_request_status, 'approved'),
    isNotNull(applications.deleted_at),
    isNotNull(applications.intended_leave_date),
    sql`${manilaDeletedDate} >= ${query.from}`,
    sql`${manilaDeletedDate} < ${query.to}`,
    sql`${manilaDeletedDate} < ${applications.intended_leave_date}`,
    isNull(properties.deleted_at),
    isNull(rooms.deleted_at),
    isNull(users.deleted_at),
    accessiblePropertyCondition(landlordId),
  ];

  if (query.propertyId) {
    conditions.push(eq(properties.id, query.propertyId));
  }

  const rows = await db
    .select({
      id: applications.id,
      boarder_id: applications.boarder_id,
      deleted_at: applications.deleted_at,
      leave_request_date: applications.leave_request_date,
      leave_request_reason: applications.leave_request_reason,
      intended_leave_date: applications.intended_leave_date,
      room_id: rooms.id,
      room_title: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
      property_id: properties.id,
      property_title: properties.title,
      first_name: users.first_name,
      last_name: users.last_name,
    })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .innerJoin(users, eq(applications.boarder_id, users.id))
    .where(and(...conditions))
    .orderBy(asc(applications.deleted_at));

  const events: CalendarEvent[] = [];

  for (const row of rows) {
    const moveOutDate = manilaDateOf(row.deleted_at);

    if (!moveOutDate || !row.intended_leave_date) {
      continue;
    }

    const subject = partyName(row.first_name, row.last_name) || `Boarder ${row.boarder_id}`;

    events.push({
      id: `application:${row.id}:tenancy_left_early`,
      type: 'tenancy_move_out',
      family: 'tenancy',
      date: moveOutDate,
      occurred_at: toIsoTimestamp(row.deleted_at, moveOutDate),
      status: 'left_early',
      approximate: false,
      subject,
      amount: null,
      late_fee: null,
      charge_type: null,
      description: null,
      period_start: null,
      period_end: null,
      reference_number: null,
      boarder: { id: Number(row.boarder_id), name: subject },
      room: { id: Number(row.room_id), name: roomLabel(row.room_title) ?? '' },
      property: { id: Number(row.property_id), name: row.property_title ?? '' },
      link: LINKS.tenancy_move_out,
      application_id: Number(row.id),
      leave_request: {
        reason: row.leave_request_reason ?? null,
        requested_on: row.leave_request_date ? toDateOnly(row.leave_request_date) : null,
        leave_date: toDateOnly(row.intended_leave_date),
      },
    });
  }

  return events;
}
