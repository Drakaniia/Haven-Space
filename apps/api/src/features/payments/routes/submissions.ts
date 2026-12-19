import { Hono, type Context } from 'hono';

import type { Env } from '../../../env';
import { authorizeUser, type AuthenticatedUser } from '../../../lib/auth';
import { requireDb } from '../../../lib/db';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { readJsonObject, type JsonRecord } from '../../../lib/validation';
import { findLandlordBoarderApplication } from '../../landlord/repositories/landlord-boarders';
import { findLandlordRoomProperty } from '../../landlord/repositories/landlord-rooms';
import {
  findSubmissionForLandlord,
  manilaDateFromSql,
  manilaToday,
  notifyBoarderOfDecision,
  reanchorNextDue,
  roundMoney,
  setChargeStatus,
  settleCharge,
  toDateOnly,
  updateSubmissionDecision,
} from '../repositories';
import { requireLandlord } from '../../landlord/routes/shared';

import {
  MAX_PROOF_BYTES,
  allowedProofTypes,
  isoDate,
  landlordUser,
  nonNegativeNumber,
  positiveNumber,
  requireBoarder,
  routeId,
  trimmed,
} from './shared';

export function registerSubmissionRoutes(router: Hono<{ Bindings: Env }>) {
  router.post('/api/landlord/submissions/:submissionId/verify', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const submissionId = routeId(c.req.param('submissionId'));

    if (!submissionId) {
      return errorResponse(404, 'Submission not found');
    }

    const submission = await findSubmissionForLandlord(db, submissionId, user.user_id);

    if (!submission) {
      return errorResponse(404, 'Submission not found');
    }

    if (submission.status !== 'pending') {
      // Verification is final in v1 (spec R5).
      return errorResponse(409, 'This payment has already been reviewed');
    }

    const paidDate = manilaDateFromSql(submission.created_at);

    await db.transaction(async tx => {
      const writer = tx as unknown as typeof db;
      await updateSubmissionDecision(writer, submissionId, {
        status: 'verified',
        verifiedBy: user.user_id,
      });
      await settleCharge(writer, Number(submission.payment_id), {
        actorId: user.user_id,
        paymentMethod: submission.payment_method,
        methodLabel: submission.payment_method_label ?? null,
        reference: submission.reference_number,
        paidDate,
      });
      await notifyBoarderOfDecision(writer, {
        boarderId: Number(submission.boarder_id),
        chargeId: Number(submission.payment_id),
        total: roundMoney(Number(submission.amount ?? 0)),
        approved: true,
      });
    });
    let nextDueDate: string | null = null;
    const applicationId = Number(submission.application_id ?? 0);

    if (submission.charge_type === 'rent' && applicationId > 0) {
      const reanchored = await reanchorNextDue(db, {
        applicationId,
        anchorDate: paidDate,
        scheduledDueDate: toDateOnly(submission.charge_due_date),
        today: manilaToday(),
      });

      nextDueDate = reanchored?.next_due_date ?? null;
    }

    return jsonResponse({
      success: true,
      message: 'Payment verified',
      data: { next_due_date: nextDueDate },
    });
  });

  router.post('/api/landlord/submissions/:submissionId/reject', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const submissionId = routeId(c.req.param('submissionId'));

    if (!submissionId) {
      return errorResponse(404, 'Submission not found');
    }

    const body = await readJsonObject(c.req.raw);
    const reason = trimmed(body, 'rejection_reason');

    if (!reason) {
      return errorResponse(400, 'rejection_reason is required');
    }

    const submission = await findSubmissionForLandlord(db, submissionId, user.user_id);

    if (!submission) {
      return errorResponse(404, 'Submission not found');
    }

    if (submission.status !== 'pending') {
      return errorResponse(409, 'This payment has already been reviewed');
    }

    await updateSubmissionDecision(db, submissionId, {
      status: 'rejected',
      verifiedBy: user.user_id,
      rejectionReason: reason,
    });
    // The charge returns to the open state; `overdue` is re-derived from its due
    // date, so a rejected claim does not hide a late payment.
    await setChargeStatus(db, Number(submission.payment_id), 'pending');
    await notifyBoarderOfDecision(db, {
      boarderId: Number(submission.boarder_id),
      chargeId: Number(submission.payment_id),
      total: roundMoney(Number(submission.amount ?? 0)),
      approved: false,
      reason,
    });

    return jsonResponse({ success: true, message: 'Payment rejected' });
  });

  // ------------------------------------------------------- tracker (D1–D33) ----

  /** The monthly per-boarder tracker (spec `payments-tracker-redesign` §5.1). */
}
