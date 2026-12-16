/**
 * Utility bill detail and list reads (issue #100): one bill with its tenant shares,
 * and the landlord and boarder bill lists built from it.
 */
import { accessiblePropertyClause } from '../../property-access/repositories/helpers';
import { centsToPesos } from './utility-bill-math';
import {
  billRoomIds,
  listBillTenants,
  listShareCharges,
  summarizeShare,
  type ShareStatus,
  type UtilityBillRow,
} from './utility-bills';

export async function getBillDetail(db: D1Database, bill: UtilityBillRow) {
  const [tenants, charges, names, events] = await Promise.all([
    listBillTenants(db, bill.id),
    listShareCharges(db, bill.id),
    db
      .prepare(
        `
          SELECT t.boarder_id,
                 TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS boarder_name,
                 COALESCE(r.room_number, r.title, '') AS room_number
          FROM utility_bill_tenants t
          JOIN users u ON u.id = t.boarder_id
          LEFT JOIN rooms r ON r.id = t.room_id
          WHERE t.bill_id = ?
        `
      )
      .bind(bill.id)
      .all<{ boarder_id: number; boarder_name: string; room_number: string }>(),
    db
      .prepare(
        `
          SELECT e.id, e.action, e.details, e.created_at,
                 TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS actor_name
          FROM utility_bill_events e
          LEFT JOIN users u ON u.id = e.actor_id
          WHERE e.bill_id = ?
          ORDER BY e.id DESC
        `
      )
      .bind(bill.id)
      .all<{
        id: number;
        action: string;
        details: string;
        created_at: string;
        actor_name: string;
      }>(),
  ]);
  const nameMap = new Map((names.results ?? []).map(row => [Number(row.boarder_id), row]));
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
    events: (events.results ?? []).map(event => ({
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

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

export async function listBillsForLandlord(
  db: D1Database,
  landlordId: number,
  propertyId: number | null
) {
  const result = await db
    .prepare(
      `
        SELECT b.*, p.title AS property_title
        FROM utility_bills b
        JOIN properties p ON p.id = b.property_id
        WHERE p.deleted_at IS NULL AND ${accessiblePropertyClause('p')}
          ${propertyId ? 'AND b.property_id = ?' : ''}
        ORDER BY CASE b.status WHEN 'draft' THEN 0 WHEN 'published' THEN 1 ELSE 2 END,
                 b.due_date DESC, b.id DESC
      `
    )
    .bind(landlordId, landlordId, ...(propertyId ? [propertyId] : []))
    .all<UtilityBillRow>();
  // shortcut: one detail read per bill; fine for a landlord's bill count, batch it if lists grow past ~100.
  return await Promise.all(
    (result.results ?? []).map(async bill => {
      const detail = await getBillDetail(db, bill);
      return { ...detail.bill, summary: detail.summary };
    })
  );
}

/** Bills the boarder holds a share in. Excluded tenants have no obligation, so see nothing. */
export async function listBillsForBoarder(db: D1Database, boarderId: number) {
  const result = await db
    .prepare(
      `
        SELECT b.*, p.title AS property_title
        FROM utility_bills b
        JOIN properties p ON p.id = b.property_id
        JOIN utility_bill_tenants t ON t.bill_id = b.id AND t.boarder_id = ?
        WHERE b.status != 'draft'
          AND (t.included = 1 OR EXISTS (
            SELECT 1 FROM payments pay
            WHERE pay.utility_bill_id = b.id AND pay.boarder_id = t.boarder_id AND pay.status = 'paid'
          ))
        ORDER BY b.due_date DESC, b.id DESC
      `
    )
    .bind(boarderId)
    .all<UtilityBillRow>();
  return await Promise.all(
    (result.results ?? []).map(async bill => {
      const detail = await getBillDetail(db, bill);
      const mine = detail.tenants.find(tenant => tenant.boarder_id === boarderId);
      return {
        ...detail.bill,
        // A boarder sees their own share only, never the other tenants'.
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
