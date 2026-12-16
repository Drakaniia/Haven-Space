import { accessiblePropertyClause } from '../../property-access/repositories/helpers';
import {
  DEFAULT_GRACE_DAYS,
  TRACKER_STATUS_ORDER,
  daysBetween,
  manilaToday,
  roundMoney,
  toDateOnly,
  trackerStatus,
  trackerStatusLabel,
} from './helpers';
import type { TrackerStatus } from '@haven-space/contracts/payments';
import { listSubmissionsForCharges } from './ledger';
import { formatCharge, type ChargeDto, type ChargeRow } from './types';
import type { TrackerRow, TrackerSummary } from '@haven-space/contracts/payments';
import {
  boarderName,
  cycleForMonth,
  deriveNextDueDate,
  lastPaymentOf,
  monthOf,
  numeric,
  recentDue,
  searchableText,
  type TenancyRow,
} from './tracker-derive';

/**
 * The monthly boarder tracker (spec `payments-tracker-redesign` §3/§5.1).
 *
 * One row per confirmed tenancy, not per charge: the row's cycle is the tenancy's
 * open **rent** charge (D6) and its state is derived, so a stale billing job can
 * never leave a wrong badge. Deposit, advance, utility and late-fee charges stay
 * in that tenancy's history (D16).
 */

export interface TrackerFilters {
  propertyId?: number;
  roomId?: number;
  /** `YYYY-MM`; narrows rows to tenancies with a rent cycle due or paid that month (D1). */
  month?: string;
  status?: string;
  dueFrom?: string;
  dueTo?: string;
  overdue?: boolean;
  needsReview?: boolean;
  search?: string;
}

export interface TrackerResponse {
  rows: TrackerRow[];
  summary: TrackerSummary;
  counts: { rows: number; needs_review: number };
}

interface TrackerChargeRow extends ChargeRow {
  pending_claims?: number | string | null;
}

interface TrackerEntry {
  row: TrackerRow;
  rents: ChargeDto[];
  lastPaidTotal: number;
}

export async function listTrackerRows(
  db: D1Database,
  landlordId: number,
  filters: TrackerFilters = {},
  today: string = manilaToday()
): Promise<TrackerResponse> {
  // Ended tenancies are read too: a tenant who moved out can still owe money or
  // have a claim waiting, and hiding them hid their payments from the landlord.
  const clauses = [
    "((app.status = 'confirmed' AND app.deleted_at IS NULL) OR app.status = 'ended')",
    'pr.deleted_at IS NULL',
    accessiblePropertyClause('pr'),
  ];
  const binds: unknown[] = [landlordId, landlordId];

  if (filters.propertyId) {
    clauses.push('r.property_id = ?');
    binds.push(filters.propertyId);
  }

  if (filters.roomId) {
    clauses.push('app.room_id = ?');
    binds.push(filters.roomId);
  }

  const search = (filters.search ?? '').trim().toLowerCase();

  if (search) {
    clauses.push(
      `(LOWER(TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, ''))) LIKE ?
        OR LOWER(COALESCE(r.room_number, r.title, '')) LIKE ?)`
    );
    binds.push(`%${search}%`, `%${search}%`);
  }

  const tenancies = await db
    .prepare(
      `
        SELECT
          app.id AS application_id,
          app.status AS tenancy_status,
          app.boarder_id,
          app.room_id,
          r.property_id AS property_id,
          COALESCE(app.confirmed_at, app.created_at) AS move_in_date,
          app.next_due_date,
          COALESCE(r.room_number, r.title) AS room_number,
          r.occupied AS room_occupied,
          r.capacity AS room_capacity,
          r.price AS room_price,
          pr.title AS property_title,
          COALESCE(pr.late_fee_grace_days, ${DEFAULT_GRACE_DAYS}) AS grace_days,
          u.first_name AS boarder_first_name,
          u.last_name AS boarder_last_name
        FROM applications app
        JOIN rooms r ON app.room_id = r.id
        JOIN properties pr ON r.property_id = pr.id
        JOIN users u ON app.boarder_id = u.id
        WHERE ${clauses.join(' AND ')}
        ORDER BY app.id ASC
      `
    )
    .bind(...binds)
    .all<TenancyRow>();

  const tenancyRows = tenancies.results ?? [];
  const applicationIds = tenancyRows.map(row => Number(row.application_id));
  const chargesByApplication = new Map<number, ChargeDto[]>();

  if (applicationIds.length > 0) {
    const placeholders = applicationIds.map(() => '?').join(', ');
    const chargeRows = await db
      .prepare(
        `
          SELECT
            pay.*,
            pr.title AS property_title,
            COALESCE(pr.late_fee_grace_days, ${DEFAULT_GRACE_DAYS}) AS grace_days,
            COALESCE(pr.late_fee_amount, 0) AS late_fee_amount,
            COALESCE(r.room_number, r.title) AS room_title,
            (
              SELECT COUNT(*) FROM payment_submissions ps
              WHERE ps.payment_id = pay.id AND ps.status = 'pending'
            ) AS pending_claims
          FROM payments pay
          JOIN properties pr ON pay.property_id = pr.id
          LEFT JOIN rooms r ON pay.room_id = r.id
          WHERE pay.application_id IN (${placeholders})
          ORDER BY pay.due_date ASC, pay.id ASC
        `
      )
      .bind(...applicationIds)
      .all<TrackerChargeRow>();

    const raw = chargeRows.results ?? [];
    const submissions = await listSubmissionsForCharges(
      db,
      raw.map(charge => Number(charge.id))
    );

    for (const charge of raw) {
      const applicationId = Number(charge.application_id);
      const list = chargesByApplication.get(applicationId) ?? [];
      list.push(formatCharge(charge, today, submissions.get(Number(charge.id)) ?? []));
      chargesByApplication.set(applicationId, list);
    }
  }

  const entries: TrackerEntry[] = [];

  for (const tenancy of tenancyRows) {
    const applicationId = Number(tenancy.application_id);
    const charges = chargesByApplication.get(applicationId) ?? [];
    const rents = charges.filter(charge => charge.charge_type === 'rent');
    const openRent =
      rents.filter(charge => charge.status !== 'paid' && charge.stored_status !== 'cancelled')[0] ??
      null;
    const paidRent = rents
      .filter(charge => charge.stored_status === 'paid' && charge.paid_date)
      .sort((left, right) => String(left.paid_date).localeCompare(String(right.paid_date)));

    const hasPendingClaim = charges.some(charge =>
      charge.submissions.some(item => item.status === 'pending')
    );
    const ended = tenancy.tenancy_status === 'ended';
    const hasOpenCharge = charges.some(
      charge => charge.status !== 'paid' && charge.stored_status !== 'cancelled'
    );
    const touchesMonth = (month: string) =>
      charges.some(
        charge =>
          monthOf(charge.due_date) === month ||
          (charge.stored_status === 'paid' && monthOf(charge.paid_date) === month)
      );

    // A claim waiting on the landlord is never hidden by the month or by a move-out:
    // the bell already told them about it.
    if (!hasPendingClaim) {
      if (ended && !hasOpenCharge && !(filters.month && touchesMonth(filters.month))) {
        continue;
      }

      // Every tenant living there that month is listed, even before their first
      // rent cycle (new tenants used to vanish until their first rent was due).
      const movedIn = monthOf(tenancy.move_in_date);

      if (filters.month && movedIn && movedIn > filters.month) {
        continue;
      }
    }

    if (search && !searchableText(tenancy, charges).includes(search)) {
      continue;
    }

    const graceDays = Math.max(numeric(tenancy.grace_days), 0);
    const dueDate = deriveNextDueDate(tenancy, openRent, today);
    const settled = !openRent && paidRent.length > 0;
    const status = trackerStatus({
      dueDate: openRent ? dueDate : null,
      graceDays,
      today,
      settled,
    });
    const remaining = openRent && dueDate ? daysBetween(today, dueDate) : null;

    // The claim's own charge id — the review drawer opens the charge that has
    // something to review, which is not always the rent cycle (D40).
    const pendingClaimCharge = charges.find(charge =>
      charge.submissions.some(item => item.status === 'pending')
    );

    // "Rejected" is about the open **rent** charge (a rejected utility claim must
    // never repaint a rent row) and only until something newer arrives: a pending
    // proof outranks it, which is exactly the promise the label makes (D3).
    const openRentSubmissions = openRent?.submissions ?? [];
    const latestOnOpenRent =
      openRentSubmissions.length > 0 ? openRentSubmissions[openRentSubmissions.length - 1] : null;
    const hasRejectedClaim =
      !openRentSubmissions.some(item => item.status === 'pending') &&
      latestOnOpenRent?.status === 'rejected';

    const row: TrackerRow = {
      application_id: applicationId,
      boarder_id: Number(tenancy.boarder_id),
      boarder_name: boarderName(tenancy),
      room_id: Number(tenancy.room_id),
      room_number: tenancy.room_number ?? '',
      room_occupied: numeric(tenancy.room_occupied),
      room_capacity: Math.max(numeric(tenancy.room_capacity), 1),
      move_in_date: toDateOnly(tenancy.move_in_date),
      monthly_rent: roundMoney(
        numeric(openRent?.amount ?? paidRent.at(-1)?.amount ?? tenancy.room_price)
      ),
      next_due_date: dueDate,
      days_remaining: remaining !== null && remaining >= 0 ? remaining : null,
      days_overdue: status === 'overdue' || status === 'in_grace' ? Math.abs(remaining ?? 0) : null,
      status,
      status_label: trackerStatusLabel(status, remaining ?? 0),
      current_charge_id: openRent ? openRent.id : null,
      amount_due: recentDue(openRent),
      last_payment: lastPaymentOf(charges),
      has_pending_claim: hasPendingClaim,
      pending_claim_charge_id: pendingClaimCharge ? Number(pendingClaimCharge.id) : null,
      pending_claim_method:
        pendingClaimCharge?.submissions.find(item => item.status === 'pending')?.payment_method ??
        null,
      tenancy_status: ended ? 'ended' : 'confirmed',
      has_rejected_claim: hasRejectedClaim,
      reminder_sent_at: openRent?.reminder_sent_at ?? null,
      other_open_charges: charges.filter(
        charge =>
          charge.charge_type !== 'rent' &&
          charge.status !== 'paid' &&
          charge.stored_status !== 'cancelled'
      ).length,
      can_remind: Boolean(openRent) && !hasPendingClaim && !openRent?.reminder_sent_at,
    };

    if (filters.status && row.status !== filters.status) {
      continue;
    }

    if (filters.overdue && row.status !== 'overdue') {
      continue;
    }

    if (filters.needsReview && !row.has_pending_claim) {
      continue;
    }

    if (filters.dueFrom && (!row.next_due_date || row.next_due_date < filters.dueFrom)) {
      continue;
    }

    if (filters.dueTo && (!row.next_due_date || row.next_due_date > filters.dueTo)) {
      continue;
    }

    entries.push({ row, rents, lastPaidTotal: paidRent.at(-1)?.total_due ?? 0 });
  }

  const severity = (status: TrackerStatus) => TRACKER_STATUS_ORDER.indexOf(status);

  entries.sort((left, right) => {
    const bySeverity = severity(left.row.status) - severity(right.row.status);

    if (bySeverity !== 0) {
      return bySeverity;
    }

    if (left.row.next_due_date && right.row.next_due_date) {
      return left.row.next_due_date.localeCompare(right.row.next_due_date);
    }

    return left.row.boarder_name.localeCompare(right.row.boarder_name);
  });

  const summary: TrackerSummary = {
    expected: 0,
    paid: 0,
    due_today: 0,
    in_grace: 0,
    overdue: 0,
  };

  for (const entry of entries) {
    const cycle = cycleForMonth(entry.rents, filters.month);

    // A month with no rent cycle for this tenant expects nothing from them.
    summary.expected += cycle ? cycle.amount : filters.month ? 0 : entry.row.monthly_rent;
    summary.paid +=
      cycle && cycle.stored_status === 'paid'
        ? cycle.total_due
        : filters.month
        ? 0
        : entry.lastPaidTotal;

    if (entry.row.status === 'due_today') {
      summary.due_today += entry.row.amount_due;
    } else if (entry.row.status === 'in_grace') {
      summary.in_grace += entry.row.amount_due;
    } else if (entry.row.status === 'overdue') {
      summary.overdue += entry.row.amount_due;
    }
  }

  return {
    rows: entries.map(entry => entry.row),
    summary: {
      expected: roundMoney(summary.expected),
      paid: roundMoney(summary.paid),
      due_today: roundMoney(summary.due_today),
      in_grace: roundMoney(summary.in_grace),
      overdue: roundMoney(summary.overdue),
    },
    counts: {
      rows: entries.length,
      needs_review: entries.filter(entry => entry.row.has_pending_claim).length,
    },
  };
}
