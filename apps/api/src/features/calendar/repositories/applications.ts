import { and, asc, eq, isNull, notInArray, sql } from 'drizzle-orm';

import { applications, properties, rooms, users, type Database } from '../../../db';
import { toDateOnly } from '../../payments/repositories/helpers';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { inWindow, manilaMidnight, partyName, roomLabel, toIsoTimestamp } from './helpers';
import { LINKS } from './types';
import type { CalendarQuery } from './types';
import type { CalendarEvent } from '@haven-space/contracts/calendar';

export async function listApplicationEvents(
  db: Database,
  landlordId: number,
  query: CalendarQuery,
  includeSettledReceived = false
): Promise<CalendarEvent[]> {
  const conditions = [
    isNull(applications.deleted_at),
    isNull(properties.deleted_at),
    isNull(rooms.deleted_at),
    isNull(users.deleted_at),
    // Rejected and withdrawn applications are not operations dates (D21).
    notInArray(applications.status, ['rejected', 'cancelled']),
    accessiblePropertyCondition(landlordId),
  ];

  if (query.propertyId) {
    conditions.push(eq(properties.id, query.propertyId));
  }

  const rows = await db
    .select({
      id: applications.id,
      boarder_id: applications.boarder_id,
      status: applications.status,
      created_at: applications.created_at,
      confirmed_at: applications.confirmed_at,
      updated_at: applications.updated_at,
      leave_request_status: applications.leave_request_status,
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
    .orderBy(asc(applications.id));

  const events: CalendarEvent[] = [];

  for (const row of rows) {
    const subject = partyName(row.first_name, row.last_name) || `Boarder ${row.boarder_id}`;
    const shared = {
      subject,
      approximate: false,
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
      application_id: Number(row.id),
      leave_request: null,
    };
    const createdDate = toDateOnly(row.created_at);
    const confirmedDate = toDateOnly(row.confirmed_at);
    // A tenancy starts when the booking was confirmed; before that there is
    // nothing to move into (`payments/schedule.ts` uses the same rule — L1).
    const moveInDate = confirmedDate || createdDate;
    const leaveStatus = row.leave_request_status ?? 'none';

    if (
      (row.status === 'pending' || includeSettledReceived) &&
      inWindow(createdDate, query.from, query.to)
    ) {
      events.push({
        ...shared,
        id: `application:${row.id}:application_received`,
        type: 'application_received',
        family: 'applications',
        date: createdDate,
        occurred_at: toIsoTimestamp(row.created_at, createdDate),
        status: 'pending',
        link: LINKS.application_received,
      });
    }

    if (
      ['accepted', 'confirmed', 'ended'].includes(row.status) &&
      inWindow(row.updated_at, query.from, query.to)
    ) {
      events.push({
        ...shared,
        id: `application:${row.id}:application_accepted`,
        type: 'application_accepted',
        family: 'applications',
        date: toDateOnly(row.updated_at),
        occurred_at: toIsoTimestamp(row.updated_at, toDateOnly(row.updated_at)),
        status: 'accepted',
        approximate: true,
        link: LINKS.application_accepted,
      });
    }

    if (confirmedDate && inWindow(confirmedDate, query.from, query.to)) {
      events.push({
        ...shared,
        id: `application:${row.id}:application_confirmed`,
        type: 'application_confirmed',
        family: 'applications',
        date: confirmedDate,
        occurred_at: toIsoTimestamp(row.confirmed_at, confirmedDate),
        status: 'confirmed',
        link: LINKS.application_confirmed,
      });
    }

    if (['confirmed', 'ended'].includes(row.status) && inWindow(moveInDate, query.from, query.to)) {
      events.push({
        ...shared,
        id: `application:${row.id}:tenancy_move_in`,
        type: 'tenancy_move_in',
        family: 'tenancy',
        date: moveInDate,
        occurred_at: manilaMidnight(moveInDate),
        status: row.status === 'ended' ? 'ended' : 'confirmed',
        link: LINKS.tenancy_move_in,
      });
    }

    if (inWindow(row.leave_request_date, query.from, query.to)) {
      events.push({
        ...shared,
        id: `application:${row.id}:leave_requested`,
        type: 'leave_requested',
        family: 'tenancy',
        date: toDateOnly(row.leave_request_date),
        occurred_at: manilaMidnight(toDateOnly(row.leave_request_date)),
        status: leaveStatus === 'none' ? 'pending' : leaveStatus,
        link: LINKS.leave_requested,
        leave_request: {
          reason: row.leave_request_reason ?? null,
          requested_on: row.leave_request_date ? toDateOnly(row.leave_request_date) : null,
          leave_date: row.intended_leave_date
            ? toDateOnly(row.intended_leave_date)
            : toDateOnly(row.leave_request_date),
        },
      });
    }

    if (inWindow(row.intended_leave_date, query.from, query.to)) {
      const leaveDate = toDateOnly(row.intended_leave_date);
      const status =
        row.status === 'ended' ? 'approved' : leaveStatus === 'none' ? 'pending' : leaveStatus;

      events.push({
        ...shared,
        id: `application:${row.id}:tenancy_move_out`,
        type: 'tenancy_move_out',
        family: 'tenancy',
        date: leaveDate,
        occurred_at: manilaMidnight(leaveDate),
        status,
        link: LINKS.tenancy_move_out,
        leave_request: {
          reason: row.leave_request_reason ?? null,
          requested_on: row.leave_request_date ? toDateOnly(row.leave_request_date) : null,
          leave_date: leaveDate,
        },
      });
    }
  }

  return events;
}
