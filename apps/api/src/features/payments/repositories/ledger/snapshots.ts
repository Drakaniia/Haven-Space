import { asc, eq, inArray, sql } from 'drizzle-orm';

import { applications, payments, properties, type Database } from '../../../../db';
import { DEFAULT_GRACE_DAYS, isDueSoon, manilaToday, roundMoney, toDateOnly } from '../helpers';

export interface BoarderPaymentSnapshot {
  application_id: number;
  payment_status: string;
  payment_due_day: number;
  last_payment_date: string | null;
  outstanding_total: number;
  next_due_date: string | null;
}

interface SnapshotAccumulator {
  application_id: number;
  has_open: boolean;
  overdue: boolean;
  due_soon: boolean;
  due_day: number;
  last_payment_date: string | null;
  outstanding_total: number;
  next_due_date: string | null;
}

export async function paymentSummariesForApplications(
  db: Database,
  applicationIds: number[],
  today: string = manilaToday()
): Promise<Map<number, BoarderPaymentSnapshot>> {
  const summaries = new Map<number, BoarderPaymentSnapshot>();

  if (applicationIds.length === 0) {
    return summaries;
  }

  const rows = await db
    .select({
      application_id: payments.application_id,
      status: payments.status,
      amount: payments.amount,
      late_fee: payments.late_fee,
      due_date: payments.due_date,
      paid_date: payments.paid_date,
      intended_leave_date: applications.intended_leave_date,
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
    })
    .from(payments)
    .leftJoin(properties, eq(payments.property_id, properties.id))
    .leftJoin(applications, eq(applications.id, payments.application_id))
    .where(inArray(payments.application_id, applicationIds))
    .orderBy(asc(payments.due_date), asc(payments.id));

  const accumulators = new Map<number, SnapshotAccumulator>();

  for (const row of rows) {
    const applicationId = Number(row.application_id);

    if (!Number.isFinite(applicationId) || applicationId <= 0) {
      continue;
    }

    const accumulator = accumulators.get(applicationId) ?? {
      application_id: applicationId,
      has_open: false,
      overdue: false,
      due_soon: false,
      due_day: 0,
      last_payment_date: null,
      outstanding_total: 0,
      next_due_date: null,
    };

    const dueDate = toDateOnly(row.due_date);
    const dueDay = Number(dueDate.slice(8, 10));

    if (!accumulator.due_day && Number.isFinite(dueDay)) {
      accumulator.due_day = dueDay;
    }

    if (row.status === 'paid') {
      const paidDate = toDateOnly(row.paid_date);

      if (
        paidDate &&
        (!accumulator.last_payment_date || paidDate > accumulator.last_payment_date)
      ) {
        accumulator.last_payment_date = paidDate;
      }

      accumulators.set(applicationId, accumulator);
      continue;
    }

    if (row.status !== 'cancelled') {
      const grace = Number(row.grace_days ?? 0);

      accumulator.has_open = true;

      const leaveDate = toDateOnly(row.intended_leave_date ?? '');
      const cutoff = leaveDate && leaveDate > today ? leaveDate : today;

      if (dueDate <= cutoff) {
        accumulator.outstanding_total = roundMoney(
          accumulator.outstanding_total + Number(row.amount ?? 0) + Number(row.late_fee ?? 0)
        );
      }
      accumulator.next_due_date = accumulator.next_due_date ?? dueDate;

      if (today > addDaysSafe(dueDate, grace)) {
        accumulator.overdue = true;
      } else if (isDueSoon(dueDate, today)) {
        accumulator.due_soon = true;
      }
    }

    accumulators.set(applicationId, accumulator);
  }

  for (const accumulator of accumulators.values()) {
    summaries.set(accumulator.application_id, {
      application_id: accumulator.application_id,
      payment_status: accumulator.has_open
        ? accumulator.overdue
          ? 'overdue'
          : accumulator.due_soon
          ? 'due_soon'
          : 'pending'
        : accumulator.last_payment_date
        ? 'paid'
        : 'none',
      payment_due_day: accumulator.due_day,
      last_payment_date: accumulator.last_payment_date,
      outstanding_total: accumulator.outstanding_total,
      next_due_date: accumulator.next_due_date,
    });
  }

  return summaries;
}

function addDaysSafe(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));

  return shifted.toISOString().slice(0, 10);
}
