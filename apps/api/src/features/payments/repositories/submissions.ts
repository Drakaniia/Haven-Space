import { HttpError } from '../../../lib/http';
import { ensureDepositAccount } from '../../deposits/repositories/accounts';
import { appendLedgerEntry } from '../../deposits/repositories/ledger';
import { and, eq, getTableColumns, isNull, sql } from 'drizzle-orm';

import { payments, paymentSubmissions, properties, rooms, users, type Database } from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { DEFAULT_GRACE_DAYS, roundMoney, toDateOnly } from './helpers';
import { insertNotification } from './notify';
import type { ChargeRow, SubmissionRow } from './types';

export interface SubmissionWithChargeRow extends SubmissionRow {
  application_id: number | null;
  boarder_id: number;
  landlord_id: number;
  charge_amount: number | string;
  charge_due_date: string;
  charge_type: string;
  charge_status: string;
  property_id: number;
  property_title: string | null;
}

export interface CreateSubmissionInput {
  chargeId: number;
  amount: number;
  submittedBy: number;
  method: string;
  methodLabel?: string | null;
  reference: string;
  proofUrl?: string | null;
  notes?: string | null;
  status?: string;
  verifiedBy?: number | null;
  verifiedAt?: string | null;
}

export async function hasPendingSubmission(db: Database, chargeId: number): Promise<boolean> {
  const [row] = await db
    .select({ id: paymentSubmissions.id })
    .from(paymentSubmissions)
    .where(
      and(eq(paymentSubmissions.payment_id, chargeId), eq(paymentSubmissions.status, 'pending'))
    )
    .limit(1);

  return Boolean(row);
}

export async function createSubmission(
  db: Database,
  input: CreateSubmissionInput
): Promise<number> {
  const [row] = await db
    .insert(paymentSubmissions)
    .values({
      payment_id: input.chargeId,
      submitted_by: input.submittedBy,
      amount: roundMoney(input.amount),
      payment_method: input.method,
      payment_method_label: input.methodLabel ?? null,
      reference_number: input.reference,
      proof_url: input.proofUrl ?? null,
      notes: input.notes ?? null,
      status: input.status ?? 'pending',
      verified_by: input.verifiedBy ?? null,
      verified_at: input.verifiedAt ?? null,
    })
    .returning({ id: paymentSubmissions.id });

  return Number(row?.id ?? 0);
}

export async function setChargeStatus(
  db: Database,
  chargeId: number,
  status: string
): Promise<void> {
  await db
    .update(payments)
    .set({
      status,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(payments.id, chargeId));
}

export async function settleCharge(
  db: Database,
  chargeId: number,
  input: {
    actorId?: number;
    paymentMethod: string;
    methodLabel?: string | null;
    reference: string;
    paidDate: string;
    notes?: string | null;
  }
): Promise<void> {
  const [bill] = await db
    .update(payments)
    .set({
      status: 'paid',
      payment_method: input.paymentMethod,
      payment_method_label:
        input.methodLabel !== undefined && input.methodLabel !== null
          ? input.methodLabel
          : sql`${payments.payment_method_label}`,
      reference_number: input.reference,
      paid_date: input.paidDate,
      notes:
        input.notes !== undefined && input.notes !== null ? input.notes : sql`${payments.notes}`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(payments.id, chargeId),
        sql`${payments.status} IN ('pending','overdue','awaiting_verification')`
      )
    )
    .returning();
  if (!bill) throw new HttpError(409, 'Charge already settled');
  if (!bill?.application_id || !['deposit', 'advance'].includes(bill.charge_type)) return;
  await ensureDepositAccount(db, bill.application_id);
  const actor = input.actorId ?? bill.landlord_id;
  const result = await db.execute(sql`SELECT da.id,concat_ws(' ',u.first_name,u.last_name) AS name
    FROM deposit_accounts da JOIN users u ON u.id=${actor} WHERE da.application_id=${bill.application_id}`);
  const row = result.rows[0]!;
  await appendLedgerEntry(
    db,
    Number(row.id),
    {
      category: bill.charge_type === 'deposit' ? 'security_deposit' : 'advance_rent',
      entry_type: 'payment',
      amount_cents: Math.round(bill.amount * 100),
      entry_date: input.paidDate.slice(0, 10),
      period_start: bill.period_start,
      period_end: bill.period_end,
      related_payment_id: chargeId,
      description: 'Verified payment #' + chargeId,
      idempotency_key: 'bill-' + chargeId,
    },
    { userId: actor, name: String(row.name) }
  );
}

export async function findSubmissionForLandlord(
  db: Database,
  submissionId: number,
  landlordId: number
): Promise<SubmissionWithChargeRow | null> {
  const [row] = await db
    .select({
      ...getTableColumns(paymentSubmissions),
      submitted_by_name: sql<string>`TRIM(COALESCE(${users.first_name}, '') || ' ' || COALESCE(${users.last_name}, ''))`,
      application_id: payments.application_id,
      boarder_id: payments.boarder_id,
      landlord_id: payments.landlord_id,
      charge_amount: payments.amount,
      charge_due_date: payments.due_date,
      charge_type: sql<string>`COALESCE(${payments.charge_type}, 'rent')`,
      charge_status: payments.status,
      property_id: payments.property_id,
      property_title: properties.title,
    })
    .from(paymentSubmissions)
    .innerJoin(payments, eq(paymentSubmissions.payment_id, payments.id))
    .innerJoin(properties, eq(payments.property_id, properties.id))
    .leftJoin(users, eq(paymentSubmissions.submitted_by, users.id))
    .where(
      and(
        eq(paymentSubmissions.id, submissionId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  return (row as unknown as SubmissionWithChargeRow) ?? null;
}

export async function updateSubmissionDecision(
  db: Database,
  submissionId: number,
  decision: { status: 'verified' | 'rejected'; verifiedBy: number; rejectionReason?: string | null }
): Promise<void> {
  await db
    .update(paymentSubmissions)
    .set({
      status: decision.status,
      verified_by: decision.verifiedBy,
      verified_at: sql`CURRENT_TIMESTAMP`,
      rejection_reason: decision.rejectionReason ?? null,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(paymentSubmissions.id, submissionId));
}

export async function findChargeForLandlordWrite(
  db: Database,
  chargeId: number,
  landlordId: number
): Promise<ChargeRow | null> {
  const [row] = await db
    .select({
      ...getTableColumns(payments),
      grace_days: sql<number>`COALESCE(${properties.late_fee_grace_days}, ${DEFAULT_GRACE_DAYS})`,
      late_fee_amount: sql<number>`COALESCE(${properties.late_fee_amount}, 0)`,
      property_title: properties.title,
      room_title: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
      boarder_first_name: users.first_name,
      boarder_last_name: users.last_name,
    })
    .from(payments)
    .innerJoin(properties, eq(payments.property_id, properties.id))
    .leftJoin(rooms, eq(payments.room_id, rooms.id))
    .leftJoin(users, eq(payments.boarder_id, users.id))
    .where(
      and(
        eq(payments.id, chargeId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  return (row as unknown as ChargeRow) ?? null;
}

export async function notifyLandlordOfSubmission(
  db: Database,
  input: {
    landlordId: number;
    chargeId: number;
    boarderName: string;
    total: number;
    dueDate: string;
  }
): Promise<void> {
  await insertNotification(db, {
    userId: input.landlordId,
    type: 'payment_submitted',
    title: 'Payment submitted for verification',
    message: `${
      input.boarderName || 'A boarder'
    } submitted ₱${input.total.toLocaleString()} for the charge due ${toDateOnly(input.dueDate)}.`,
    metadata: {
      charge_id: input.chargeId,
      amount: input.total,
      due_date: toDateOnly(input.dueDate),
    },
  });
}

export async function notifyBoarderOfDecision(
  db: Database,
  input: {
    boarderId: number;
    chargeId: number;
    total: number;
    approved: boolean;
    reason?: string | null;
    type?: string;
  }
): Promise<void> {
  await insertNotification(db, {
    userId: input.boarderId,
    type: input.type ?? (input.approved ? 'payment_verified' : 'payment_rejected'),
    title: input.approved ? 'Payment verified' : 'Payment needs attention',
    message: input.approved
      ? `Your ₱${input.total.toLocaleString()} payment was verified.`
      : `Your ₱${input.total.toLocaleString()} payment was rejected: ${
          input.reason ?? 'see your landlord.'
        }`,
    metadata: { charge_id: input.chargeId, amount: input.total, reason: input.reason ?? null },
  });
}
