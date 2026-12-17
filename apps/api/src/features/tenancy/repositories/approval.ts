import { and, eq, isNull, sql } from 'drizzle-orm';

import { openDepositSettlement } from '../../deposits/repositories/settlement';
import { applications, notifications, users, type Database } from '../../../db';
import { freeRoom } from '../../applications/repositories/application-writes';
import { cancelTenancyAmenitiesForApplications } from '../../payments/repositories/amenities';
import { formatLongDate } from './helpers';
import {
  createLeaveConversation,
  createLeaveMessage,
  findLeaveConversation,
  touchConversation,
} from './leave';

/**
 * Approve a leave request without ending the tenancy yet (spec
 * `approve-leave-request` §4.1, amended by `leave-now` §4.1). The room is
 * released immediately; open charges are deliberately left alone so the tenant
 * must settle them before an early exit. `status`/`deleted_at` stay untouched so
 * the tenant remains listed as "Leaving approved" until their leave date.
 *
 * The approver is stamped twice: `approved_by` links the account, while
 * `approved_by_name` is the snapshot that still renders after a rename or a
 * deleted account (spec `approve-leave-request` §4.8).
 */
export async function approvePendingLeaveRequest(
  db: Database,
  applicationId: number,
  roomId: number,
  approver: { id: number; name: string }
): Promise<{ approvedAt: string | null }> {
  const [row] = await db
    .update(applications)
    .set({
      leave_request_status: 'approved',
      approved_at: sql`CURRENT_TIMESTAMP`,
      approved_by: approver.id,
      approved_by_name: approver.name,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(applications.id, applicationId))
    .returning({ approved_at: applications.approved_at });

  await freeRoom(db, roomId);

  return { approvedAt: row?.approved_at ?? null };
}

/**
 * End an approved tenancy on the tenant's request (spec `leave-now` §4.3).
 *
 * Returns false when the guarded update matches nothing — a double click, a
 * second tab, or a tenancy that was already ended/removed.
 */
export async function endApprovedLeaveNow(
  db: Database,
  applicationId: number,
  boarderId: number
): Promise<boolean> {
  const updated = await db
    .update(applications)
    .set({
      status: 'ended',
      deleted_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.boarder_id, boarderId),
        eq(applications.status, 'confirmed'),
        isNull(applications.deleted_at),
        eq(applications.leave_request_status, 'approved')
      )
    )
    .returning({ id: applications.id });

  if (updated.length === 0) {
    return false;
  }

  await db
    .update(users)
    .set({
      boarder_status: 'new',
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(users.id, boarderId));

  await cancelTenancyAmenitiesForApplications(db, [applicationId]);
  await openDepositSettlement(db, applicationId);

  return true;
}

/**
 * Tell the tenant their leave was approved: one bell notification plus a
 * landlord-authored message in the leave conversation (spec §4.4). Message and
 * notification failures must not roll back the approval, so callers await this
 * only after the state change has been written.
 */
export async function notifyBoarderOfLeaveApproval(
  db: Database,
  input: {
    applicationId: number;
    boarderId: number;
    landlordId: number;
    propertyId: number;
    propertyName: string;
    /** The approving user — named in the copy and credited as the sender. */
    landlordName: string;
    senderId: number;
    leaveDate: string;
  }
): Promise<void> {
  const formattedDate = formatLongDate(input.leaveDate);
  const message =
    `Your leave request has been approved. Your tenancy at ${input.propertyName} ` +
    `ends on ${formattedDate}.`;
  const existing = await findLeaveConversation(
    db,
    input.propertyId,
    input.boarderId,
    input.landlordId
  );
  const conversationId = existing
    ? Number(existing.id)
    : await createLeaveConversation(
        db,
        `Leave Request - ${input.propertyName}`,
        input.propertyId,
        input.boarderId,
        input.landlordId
      );

  if (existing) {
    await touchConversation(db, conversationId);
  }

  await createLeaveMessage(db, conversationId, input.senderId, message);

  await db.insert(notifications).values({
    user_id: input.boarderId,
    type: 'leave_request_approved',
    title: `Leave approved by ${input.landlordName}`,
    message,
    metadata: {
      application_id: input.applicationId,
      intended_leave_date: input.leaveDate,
      // The bell reads this to know where tapping the row goes (§4.6).
      route: '/boarder/tenancy',
    },
  });
}

/**
 * Tell the landlord their tenant moved out before the approved date (spec
 * `leave-now` §4.5). Best-effort, like the approval notification: the tenancy has
 * already ended when this is called.
 */
export async function notifyLandlordOfEarlyMoveOut(
  db: Database,
  input: {
    applicationId: number;
    landlordId: number;
    boarderName: string;
    propertyId: number;
    propertyName: string;
    roomId: number;
    roomNumber: string | null;
    approvedLeaveDate: string;
    moveOutDate: string;
  }
): Promise<void> {
  const room = input.roomNumber || 'their room';
  const message =
    `${input.boarderName} moved out of ${room} at ${input.propertyName} today, ` +
    `earlier than the approved ${formatLongDate(input.approvedLeaveDate)}.`;

  await db.insert(notifications).values({
    user_id: input.landlordId,
    type: 'boarder_left_early',
    title: 'Boarder moved out early',
    message,
    metadata: {
      application_id: input.applicationId,
      property_id: input.propertyId,
      room_id: input.roomId,
      room_number: input.roomNumber,
      approved_leave_date: input.approvedLeaveDate,
      actual_move_out_date: input.moveOutDate,
    },
  });
}
