import { and, asc, eq, getTableColumns, isNull, ne, sql } from 'drizzle-orm';

import { payments, properties, rooms, users, type Database } from '../../../db';
import { DEFAULT_GRACE_DAYS, isDueSoon, toDateOnly } from '../../payments/repositories/helpers';
import { formatCharge, type ChargeRow } from '../../payments/repositories/types';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { inWindow, manilaMidnight, toIsoTimestamp } from './helpers';
import { LINKS } from './types';
import type { CalendarQuery } from './types';
import type { CalendarEvent, CalendarFamily, CalendarParty } from '@haven-space/contracts/calendar';

export async function listChargeEvents(
  db: Database,
  landlordId: number,
  query: CalendarQuery,
  referenceDate: string
): Promise<CalendarEvent[]> {
  const conditions = [
    isNull(properties.deleted_at),
    accessiblePropertyCondition(landlordId),
    ne(payments.status, 'cancelled'),
    sql`(
      (${payments.due_date} >= ${query.from} AND ${payments.due_date} < ${query.to})
      OR (
        ${payments.paid_date} IS NOT NULL
        AND to_char(${payments.paid_date} AT TIME ZONE 'UTC', 'YYYY-MM-DD') >= ${query.from}
        AND to_char(${payments.paid_date} AT TIME ZONE 'UTC', 'YYYY-MM-DD') < ${query.to}
      )
    )`,
  ];

  if (query.propertyId) {
    conditions.push(eq(payments.property_id, query.propertyId));
  }

  const rows = await db
    .select({
      ...getTableColumns(payments),
      property_title: properties.title,
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
      room_title: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
      boarder_first_name: users.first_name,
      boarder_last_name: users.last_name,
    })
    .from(payments)
    .innerJoin(properties, eq(payments.property_id, properties.id))
    .leftJoin(rooms, eq(payments.room_id, rooms.id))
    .leftJoin(users, eq(payments.boarder_id, users.id))
    .where(and(...conditions))
    .orderBy(asc(payments.due_date), asc(payments.id));

  const events: CalendarEvent[] = [];

  for (const row of rows as unknown as ChargeRow[]) {
    const charge = formatCharge(row, referenceDate, []);
    const subject = charge.boarder_name ?? `Boarder ${charge.boarder_id}`;
    const boarder: CalendarParty | null = charge.boarder_name
      ? { id: charge.boarder_id, name: charge.boarder_name }
      : null;
    const shared = {
      family: 'money' as CalendarFamily,
      amount: charge.total_due,
      late_fee: charge.late_fee,
      charge_type: charge.charge_type,
      description: charge.description,
      period_start: charge.period_start,
      period_end: charge.period_end,
      boarder,
      room: { id: charge.room_id, name: charge.room_title ?? '' },
      property: { id: charge.property_id, name: charge.property_title ?? '' },
      application_id: null,
      leave_request: null,
    };

    if (inWindow(charge.due_date, query.from, query.to)) {
      events.push({
        ...shared,
        id: `charge:${charge.id}:charge_due`,
        type: 'charge_due',
        date: charge.due_date,
        occurred_at: manilaMidnight(charge.due_date),
        subject,
        status:
          charge.status === 'pending' && isDueSoon(charge.due_date, referenceDate)
            ? 'due_soon'
            : charge.status,
        approximate: false,
        reference_number: charge.reference_number,
        link: LINKS.charge_due,
      });
    }

    if (inWindow(charge.paid_date, query.from, query.to) && charge.paid_date) {
      events.push({
        ...shared,
        id: `charge:${charge.id}:payment_received`,
        type: 'payment_received',
        date: toDateOnly(charge.paid_date),
        occurred_at: toIsoTimestamp(row.updated_at, charge.paid_date),
        subject,
        status: 'paid',
        approximate: false,
        reference_number: charge.reference_number,
        link: LINKS.payment_received,
      });
    }
  }

  return events;
}
