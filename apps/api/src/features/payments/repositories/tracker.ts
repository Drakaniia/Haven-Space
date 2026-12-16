import { and, asc, eq, getTableColumns, inArray, isNull, sql, type SQL } from 'drizzle-orm';

import { applications, payments, properties, rooms, users, type Database } from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';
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
import type { TrackerRow, TrackerStatus, TrackerSummary } from '@haven-space/contracts/payments';
import { listSubmissionsForCharges } from './ledger';
import { formatCharge, type ChargeDto, type ChargeRow } from './types';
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

export interface TrackerFilters {
  propertyId?: number;
  roomId?: number;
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

interface TrackerEntry {
  row: TrackerRow;
  rents: ChargeDto[];
  lastPaidTotal: number;
}

export async function listTrackerRows(
  db: Database,
  landlordId: number,
  filters: TrackerFilters = {},
  today: string = manilaToday()
): Promise<TrackerResponse> {
  const conditions: SQL[] = [
    sql`((${applications.status} = 'confirmed' AND ${applications.deleted_at} IS NULL) OR ${applications.status} = 'ended')`,
    isNull(properties.deleted_at),
    accessiblePropertyCondition(landlordId),
  ];

  if (filters.propertyId) {
    conditions.push(eq(rooms.property_id, filters.propertyId));
  }

  if (filters.roomId) {
    conditions.push(eq(applications.room_id, filters.roomId));
  }

  const search = (filters.search ?? '').trim().toLowerCase();

  if (search) {
    const pattern = `%${search}%`;
    conditions.push(
      sql`(LOWER(TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))) LIKE ${pattern}
        OR LOWER(COALESCE(${rooms.room_number}, ${rooms.title}, '')) LIKE ${pattern})`
    );
  }

  const tenancyRows = (await db
    .select({
      application_id: applications.id,
      tenancy_status: applications.status,
      boarder_id: applications.boarder_id,
      room_id: applications.room_id,
      property_id: rooms.property_id,
      move_in_date: sql<string>`COALESCE(${applications.confirmed_at}, ${applications.created_at})`,
      next_due_date: applications.next_due_date,
      room_number: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
      room_occupied: rooms.occupied,
      room_capacity: rooms.capacity,
      room_price: rooms.price,
      property_title: properties.title,
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
      boarder_first_name: users.first_name,
      boarder_last_name: users.last_name,
    })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .innerJoin(properties, eq(rooms.property_id, properties.id))
    .innerJoin(users, eq(applications.boarder_id, users.id))
    .where(and(...conditions))
    .orderBy(asc(applications.id))) as unknown as TenancyRow[];

  const applicationIds = tenancyRows.map(row => Number(row.application_id));
  const chargesByApplication = new Map<number, ChargeDto[]>();

  if (applicationIds.length > 0) {
    const raw = (await db
      .select({
        ...getTableColumns(payments),
        property_title: properties.title,
        grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
        late_fee_amount: sql<number>`COALESCE(${properties.late_fee_amount}, 0)`,
        room_title: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
        pending_claims: sql<number>`(
          SELECT COUNT(*) FROM payment_submissions ps
          WHERE ps.payment_id = ${payments.id} AND ps.status = 'pending'
        )`,
      })
      .from(payments)
      .innerJoin(properties, eq(payments.property_id, properties.id))
      .leftJoin(rooms, eq(payments.room_id, rooms.id))
      .where(inArray(payments.application_id, applicationIds))
      .orderBy(asc(payments.due_date), asc(payments.id))) as unknown as ChargeRow[];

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

    if (!hasPendingClaim) {
      if (ended && !hasOpenCharge && !(filters.month && touchesMonth(filters.month))) {
        continue;
      }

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

    const pendingClaimCharge = charges.find(charge =>
      charge.submissions.some(item => item.status === 'pending')
    );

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
