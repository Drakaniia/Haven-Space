import { and, desc, eq, getTableColumns, isNull, sql } from 'drizzle-orm';

import { applications, payments, properties, rooms, users, type Database } from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { DEFAULT_GRACE_DAYS, manilaToday, roundMoney, toDateOnly } from './helpers';
import { listSubmissionsForCharges } from './ledger';
import { formatCharge, type ChargeDto, type ChargeRow } from './types';
import { boarderName, numeric, type TenancyRow } from './tracker-derive';

export interface TenancyPaymentHistory {
  tenancy: {
    application_id: number;
    boarder_id: number;
    boarder_name: string;
    room_number: string;
    property_title: string;
    move_in_date: string;
    next_due_date: string | null;
    monthly_rent: number;
  };
  charges: ChargeDto[];
}

export async function listTenancyPaymentHistory(
  db: Database,
  landlordId: number,
  applicationId: number,
  today: string = manilaToday()
): Promise<TenancyPaymentHistory | null> {
  const [tenancy] = await db
    .select({
      application_id: applications.id,
      boarder_id: applications.boarder_id,
      next_due_date: applications.next_due_date,
      move_in_date: sql<string>`COALESCE(${applications.confirmed_at}, ${applications.created_at})`,
      room_number: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
      room_price: rooms.price,
      property_title: properties.title,
      boarder_first_name: users.first_name,
      boarder_last_name: users.last_name,
    })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .innerJoin(users, eq(applications.boarder_id, users.id))
    .where(
      and(
        eq(applications.id, applicationId),
        isNull(applications.deleted_at),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  if (!tenancy) {
    return null;
  }

  const raw = await db
    .select({
      ...getTableColumns(payments),
      property_title: properties.title,
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
      late_fee_amount: sql<number>`COALESCE(${properties.late_fee_amount}, 0)`,
      room_title: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
    })
    .from(payments)
    .innerJoin(properties, eq(payments.property_id, properties.id))
    .leftJoin(rooms, eq(payments.room_id, rooms.id))
    .where(
      and(
        eq(payments.application_id, applicationId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .orderBy(desc(payments.due_date), desc(payments.id));

  const submissions = await listSubmissionsForCharges(
    db,
    raw.map(charge => Number(charge.id))
  );

  const tenancyRow = tenancy as unknown as TenancyRow;

  return {
    tenancy: {
      application_id: Number(tenancyRow.application_id),
      boarder_id: Number(tenancyRow.boarder_id),
      boarder_name: boarderName(tenancyRow),
      room_number: tenancyRow.room_number ?? '',
      property_title: tenancyRow.property_title ?? '',
      move_in_date: toDateOnly(tenancyRow.move_in_date),
      next_due_date: tenancyRow.next_due_date ? toDateOnly(tenancyRow.next_due_date) : null,
      monthly_rent: roundMoney(numeric(tenancyRow.room_price)),
    },
    charges: (raw as unknown as ChargeRow[]).map(charge =>
      formatCharge(charge, today, submissions.get(Number(charge.id)) ?? [])
    ),
  };
}
