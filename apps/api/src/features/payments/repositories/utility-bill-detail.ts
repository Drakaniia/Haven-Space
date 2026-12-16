import { and, desc, eq, getTableColumns, isNull, ne, sql, type SQL } from 'drizzle-orm';

import {
  properties,
  rooms,
  users,
  utilityBillEvents,
  utilityBills,
  utilityBillTenants,
  type Database,
} from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { centsToPesos } from './utility-bill-math';
import {
  billRoomIds,
  listBillTenants,
  listShareCharges,
  summarizeShare,
  type ShareStatus,
  type UtilityBillRow,
} from './utility-bills';

export async function getBillDetail(db: Database, bill: UtilityBillRow) {
  const [tenants, charges, names, events] = await Promise.all([
    listBillTenants(db, bill.id),
    listShareCharges(db, bill.id),
    db
      .select({
        boarder_id: utilityBillTenants.boarder_id,
        boarder_name: sql<string>`TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))`,
        room_number: sql<string>`COALESCE(${rooms.room_number}, ${rooms.title}, '')`,
      })
      .from(utilityBillTenants)
      .innerJoin(users, eq(users.id, utilityBillTenants.boarder_id))
      .leftJoin(rooms, eq(rooms.id, utilityBillTenants.room_id))
      .where(eq(utilityBillTenants.bill_id, bill.id)),
    db
      .select({
        id: utilityBillEvents.id,
        action: utilityBillEvents.action,
        details: utilityBillEvents.details,
        created_at: utilityBillEvents.created_at,
        actor_name: sql<string>`TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))`,
      })
      .from(utilityBillEvents)
      .leftJoin(users, eq(users.id, utilityBillEvents.actor_id))
      .where(eq(utilityBillEvents.bill_id, bill.id))
      .orderBy(desc(utilityBillEvents.id)),
  ]);
  const nameMap = new Map(names.map(row => [Number(row.boarder_id), row]));
  const tenantDtos = tenants.map(tenant => {
    const own = charges.filter(charge => charge.boarder_id === tenant.boarder_id);
    return {
      ...tenant,
      boarder_name: nameMap.get(tenant.boarder_id)?.boarder_name ?? '',
      room_number: nameMap.get(tenant.boarder_id)?.room_number ?? '',
      amount: centsToPesos(tenant.amount_cents),
      ...summarizeShare(own, tenant),
      charges: own,
    };
  });
  return {
    bill: formatBill(bill),
    tenants: tenantDtos,
    summary: summarizeBill(bill, tenantDtos),
    events: events.map(event => ({
      ...event,
      details: safeJson(event.details),
    })),
  };
}

export function formatBill(bill: UtilityBillRow) {
  return { ...bill, room_ids: billRoomIds(bill), total: centsToPesos(bill.total_cents) };
}

function summarizeBill(
  bill: UtilityBillRow,
  tenants: Array<{
    included: number;
    status: ShareStatus;
    paid_cents: number;
    outstanding_cents: number;
  }>
) {
  const included = tenants.filter(tenant => tenant.included);
  const count = (status: ShareStatus) => included.filter(tenant => tenant.status === status).length;
  return {
    total: centsToPesos(bill.total_cents),
    collected: centsToPesos(included.reduce((sum, tenant) => sum + tenant.paid_cents, 0)),
    outstanding: centsToPesos(included.reduce((sum, tenant) => sum + tenant.outstanding_cents, 0)),
    included_count: included.length,
    excluded_count: tenants.length - included.length,
    paid_count: count('paid'),
    unpaid_count: count('unpaid') + count('overdue') + count('pending_verification'),
    pending_verification_count: count('pending_verification'),
    overdue_count: count('overdue'),
  };
}

function safeJson(value: unknown): unknown {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value ?? {};
}

export async function listBillsForLandlord(
  db: Database,
  landlordId: number,
  propertyId: number | null
) {
  const conditions: SQL[] = [
    isNull(properties.deleted_at),
    accessiblePropertyCondition(landlordId),
  ];

  if (propertyId) {
    conditions.push(eq(utilityBills.property_id, propertyId));
  }

  const rows = (await db
    .select({
      ...getTableColumns(utilityBills),
      property_title: properties.title,
    })
    .from(utilityBills)
    .innerJoin(properties, eq(properties.id, utilityBills.property_id))
    .where(and(...conditions))
    .orderBy(
      sql`CASE ${utilityBills.status} WHEN 'draft' THEN 0 WHEN 'published' THEN 1 ELSE 2 END`,
      desc(utilityBills.due_date),
      desc(utilityBills.id)
    )) as unknown as UtilityBillRow[];

  return await Promise.all(
    rows.map(async bill => {
      const detail = await getBillDetail(db, bill);
      return { ...detail.bill, summary: detail.summary };
    })
  );
}

export async function listBillsForBoarder(db: Database, boarderId: number) {
  const rows = (await db
    .select({
      ...getTableColumns(utilityBills),
      property_title: properties.title,
    })
    .from(utilityBills)
    .innerJoin(properties, eq(properties.id, utilityBills.property_id))
    .innerJoin(
      utilityBillTenants,
      and(
        eq(utilityBillTenants.bill_id, utilityBills.id),
        eq(utilityBillTenants.boarder_id, boarderId)
      )
    )
    .where(
      and(
        ne(utilityBills.status, 'draft'),
        sql`(${utilityBillTenants.included} = true OR EXISTS (
          SELECT 1 FROM payments pay
          WHERE pay.utility_bill_id = ${utilityBills.id}
            AND pay.boarder_id = ${utilityBillTenants.boarder_id}
            AND pay.status = 'paid'
        ))`
      )
    )
    .orderBy(desc(utilityBills.due_date), desc(utilityBills.id))) as unknown as UtilityBillRow[];

  return await Promise.all(
    rows.map(async bill => {
      const detail = await getBillDetail(db, bill);
      const mine = detail.tenants.find(tenant => tenant.boarder_id === boarderId);
      return {
        ...detail.bill,
        share: mine
          ? {
              amount: mine.amount,
              status: mine.status,
              paid: centsToPesos(mine.paid_cents),
              outstanding: centsToPesos(mine.outstanding_cents),
              refund_due: centsToPesos(mine.refund_due_cents),
              open_charge_id: mine.open_charge_id,
              charges: mine.charges,
            }
          : null,
        included_count: detail.summary.included_count,
      };
    })
  );
}
