/**
 * Utility bills (issue #100) — reads and the draft snapshot. A bill belongs to one
 * property; billing responsibility belongs to individual tenants, each recorded in
 * `utility_bill_tenants` (included or excluded, with a reason). Published shares are
 * `payments` rows tagged with `utility_bill_id`; writes live in `utility-bill-writes.ts`.
 */
import { accessiblePropertyClause } from '../../property-access/repositories/helpers';
import { DEFAULT_GRACE_DAYS, effectiveStatus, manilaToday, toDateOnly } from './helpers';
import { centsToPesos, pesosToCents, splitEqually } from './utility-bill-math';

export type UtilityBillStatus = 'draft' | 'published' | 'cancelled';

export interface UtilityBillRow {
  id: number;
  property_id: number;
  property_title?: string;
  category: string;
  title: string;
  description: string | null;
  total_cents: number;
  period_start: string;
  period_end: string;
  due_date: string;
  room_ids: string;
  allocation_method: 'equal' | 'manual';
  collection_mode: 'app' | 'manual';
  image_url: string | null;
  status: UtilityBillStatus;
  cancel_reason: string | null;
  created_by: number | null;
  published_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EligibleTenant {
  application_id: number;
  boarder_id: number;
  boarder_name: string;
  room_id: number;
  room_number: string;
  move_in: string;
  move_out: string | null;
  /** Moved in after the period started or leaves before it ends. */
  mid_period: boolean;
}

export interface BillTenantInput {
  boarder_id: number;
  included: boolean;
  exclusion_reason: string | null;
  /** Manual allocation only, in pesos. */
  amount?: number;
  collected?: boolean;
}

export interface BillTenantRow {
  boarder_id: number;
  application_id: number;
  room_id: number;
  included: number;
  exclusion_reason: string | null;
  amount_cents: number;
  collected: number;
  refunded_cents: number;
}

export interface ShareChargeRow {
  id: number;
  boarder_id: number;
  amount: number;
  status: string;
  due_date: string;
  paid_date: string | null;
  payment_method: string | null;
}

export class UtilityBillError extends Error {
  constructor(
    public status: number,
    message: string,
    public code = 'invalid_bill'
  ) {
    super(message);
  }
}

export function billRoomIds(bill: Pick<UtilityBillRow, 'room_ids'>): number[] {
  try {
    const parsed = JSON.parse(bill.room_ids);
    return Array.isArray(parsed) ? parsed.map(Number).filter(id => id > 0) : [];
  } catch {
    return [];
  }
}

/**
 * Tenants whose stay overlaps the coverage period, in the selected rooms (empty =
 * whole property). Uses tenancy start (confirmed) and end (approved leave date or the
 * day the tenancy ended) so someone who left before the period is never offered.
 */
export async function listEligibleTenants(
  db: D1Database,
  propertyId: number,
  roomIds: number[],
  periodStart: string,
  periodEnd: string
): Promise<EligibleTenant[]> {
  const roomFilter = roomIds.length > 0 ? `AND r.id IN (${roomIds.map(() => '?').join(', ')})` : '';
  const result = await db
    .prepare(
      `
        SELECT app.id AS application_id, app.boarder_id, app.room_id,
               COALESCE(r.room_number, r.title, '') AS room_number,
               TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS boarder_name,
               DATE(COALESCE(app.confirmed_at, app.created_at)) AS move_in,
               CASE
                 WHEN app.status = 'ended' THEN DATE(COALESCE(app.deleted_at, app.updated_at))
                 WHEN app.leave_request_status = 'approved' THEN app.intended_leave_date
               END AS move_out
        FROM applications app
        JOIN rooms r ON r.id = app.room_id
        JOIN users u ON u.id = app.boarder_id
        WHERE r.property_id = ?
          AND ((app.status = 'confirmed' AND app.deleted_at IS NULL) OR app.status = 'ended')
          AND DATE(COALESCE(app.confirmed_at, app.created_at)) <= ?
          ${roomFilter}
        ORDER BY app.id DESC
      `
    )
    .bind(propertyId, periodEnd, ...roomIds)
    .all<Omit<EligibleTenant, 'mid_period'>>();
  const seen = new Set<number>();
  const tenants: EligibleTenant[] = [];
  for (const row of result.results ?? []) {
    const moveOut = row.move_out ? toDateOnly(row.move_out) : null;
    // Latest tenancy wins when a boarder had two in the property.
    if ((moveOut && moveOut < periodStart) || seen.has(Number(row.boarder_id))) {
      continue;
    }
    seen.add(Number(row.boarder_id));
    tenants.push({
      ...row,
      application_id: Number(row.application_id),
      boarder_id: Number(row.boarder_id),
      room_id: Number(row.room_id),
      move_out: moveOut,
      mid_period: row.move_in > periodStart || Boolean(moveOut && moveOut < periodEnd),
    });
  }
  return tenants.sort((a, b) => a.boarder_id - b.boarder_id);
}

/**
 * Validate the landlord's tenant choices against the eligible list (a client can't
 * bill someone outside the scope) and compute each included tenant's share in cents.
 */
export function buildTenantSnapshot(
  eligible: EligibleTenant[],
  choices: BillTenantInput[],
  totalCents: number,
  allocation: 'equal' | 'manual',
  requireComplete: boolean
): BillTenantRow[] {
  const byBoarder = new Map(choices.map(choice => [Number(choice.boarder_id), choice]));
  for (const boarderId of byBoarder.keys()) {
    if (!eligible.some(tenant => tenant.boarder_id === boarderId)) {
      throw new UtilityBillError(422, `Tenant ${boarderId} is not in this bill's scope`);
    }
  }
  // Tenants the client didn't mention default to included (mid-period ones too, flagged in the UI).
  const rows = eligible.map(tenant => {
    const choice = byBoarder.get(tenant.boarder_id);
    const included = choice ? Boolean(choice.included) : true;
    const reason = choice?.exclusion_reason?.trim() || null;
    if (requireComplete && !included && !reason) {
      throw new UtilityBillError(422, `Give a reason for excluding ${tenant.boarder_name}`);
    }
    return {
      boarder_id: tenant.boarder_id,
      application_id: tenant.application_id,
      room_id: tenant.room_id,
      included: included ? 1 : 0,
      exclusion_reason: included ? null : reason,
      amount_cents: 0,
      collected: included && choice?.collected ? 1 : 0,
      refunded_cents: 0,
      manual: choice?.amount,
    };
  });
  const included = rows.filter(row => row.included);
  if (requireComplete && included.length === 0) {
    throw new UtilityBillError(422, 'Include at least one tenant');
  }
  if (allocation === 'equal') {
    splitEqually(totalCents, included.length).forEach((cents, index) => {
      included[index].amount_cents = cents;
    });
  } else {
    let sum = 0;
    for (const row of included) {
      const cents = pesosToCents(row.manual ?? 0);
      if (cents === null) {
        throw new UtilityBillError(422, 'Each share must be a valid amount');
      }
      row.amount_cents = cents;
      sum += cents;
    }
    if (requireComplete && sum !== totalCents) {
      throw new UtilityBillError(
        422,
        `Shares add up to ₱${centsToPesos(sum).toFixed(2)} but the bill is ₱${centsToPesos(totalCents).toFixed(2)}`,
        'allocation_mismatch'
      );
    }
  }
  return rows.map(({ manual: _manual, ...row }) => row);
}

export async function findBillForLandlord(
  db: D1Database,
  billId: number,
  landlordId: number
): Promise<UtilityBillRow | null> {
  return await db
    .prepare(
      `
        SELECT b.*, p.title AS property_title
        FROM utility_bills b
        JOIN properties p ON p.id = b.property_id
        WHERE b.id = ? AND p.deleted_at IS NULL AND ${accessiblePropertyClause('p')}
      `
    )
    .bind(billId, landlordId, landlordId)
    .first<UtilityBillRow>();
}

export async function listBillTenants(db: D1Database, billId: number): Promise<BillTenantRow[]> {
  const result = await db
    .prepare('SELECT * FROM utility_bill_tenants WHERE bill_id = ? ORDER BY boarder_id')
    .bind(billId)
    .all<BillTenantRow>();
  return result.results ?? [];
}

export async function listShareCharges(db: D1Database, billId: number): Promise<ShareChargeRow[]> {
  const result = await db
    .prepare(
      `
        SELECT pay.id, pay.boarder_id, pay.amount, pay.status, pay.due_date, pay.paid_date,
               pay.payment_method,
               COALESCE(p.late_fee_grace_days, ?) AS grace_days
        FROM payments pay
        JOIN properties p ON p.id = pay.property_id
        WHERE pay.utility_bill_id = ?
        ORDER BY pay.id
      `
    )
    .bind(DEFAULT_GRACE_DAYS, billId)
    .all<ShareChargeRow & { grace_days: number }>();
  const today = manilaToday();
  return (result.results ?? []).map(({ grace_days, ...row }) => ({
    ...row,
    status: effectiveStatus(row.status, toDateOnly(row.due_date), Number(grace_days), today),
  }));
}

export type ShareStatus = 'paid' | 'pending_verification' | 'overdue' | 'unpaid' | 'cancelled';

/** One tenant's standing on the bill, from their share charges. */
export function summarizeShare(charges: ShareChargeRow[], tenant: BillTenantRow) {
  const paidCents = charges
    .filter(charge => charge.status === 'paid')
    .reduce((sum, charge) => sum + (pesosToCents(charge.amount) ?? 0), 0);
  const open = charges.filter(charge =>
    ['pending', 'awaiting_verification', 'overdue'].includes(charge.status)
  );
  const status: ShareStatus = !tenant.included
    ? 'cancelled'
    : open.some(charge => charge.status === 'awaiting_verification')
      ? 'pending_verification'
      : open.some(charge => charge.status === 'overdue')
        ? 'overdue'
        : open.length > 0
          ? 'unpaid'
          : paidCents > 0 || tenant.amount_cents === 0
            ? 'paid'
            : 'cancelled';
  return {
    status,
    paid_cents: paidCents,
    outstanding_cents: open.reduce((sum, charge) => sum + (pesosToCents(charge.amount) ?? 0), 0),
    refund_due_cents: Math.max(0, paidCents - tenant.refunded_cents - tenant.amount_cents),
    open_charge_id: open[0]?.id ?? null,
  };
}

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
      .all<{ id: number; action: string; details: string; created_at: string; actor_name: string }>(),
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
  tenants: Array<{ included: number; status: ShareStatus; paid_cents: number; outstanding_cents: number }>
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

export async function logBillEvent(
  db: D1Database,
  billId: number,
  actorId: number,
  action: string,
  details: unknown = {}
): Promise<void> {
  await db
    .prepare('INSERT INTO utility_bill_events (bill_id, actor_id, action, details) VALUES (?, ?, ?, ?)')
    .bind(billId, actorId, action, JSON.stringify(details))
    .run();
}
