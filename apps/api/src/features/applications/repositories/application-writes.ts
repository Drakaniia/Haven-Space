import { and, eq, inArray, ne, sql } from 'drizzle-orm';

import { ensureDepositAccount } from '../../deposits/repositories/accounts';
import { applications, roommateRoomProposals, rooms, users, type Database } from '../../../db';

export interface CreateApplicationInput {
  boarderId: number;
  landlordId: number;
  roomId: number;
  message: string;
  status: string;
}

/**
 * Occupancy is a delta model (spec `create-listing-room-details` D7/D8): a
 * confirmed booking adds one occupant, an approved leave removes one, and the
 * room only leaves `available` once every slot is taken. A landlord's manual
 * correction on the room edit page is preserved because these statements adjust
 * the stored count instead of recomputing it.
 */
export async function occupyRoom(db: Database, roomId: number): Promise<void> {
  await db
    .update(rooms)
    .set({
      occupied: sql`${rooms.occupied} + 1`,
      status: sql`CASE
        WHEN ${rooms.occupied} + 1 >= ${rooms.capacity} AND ${rooms.status} != 'maintenance' THEN 'occupied'
        ELSE ${rooms.status}
      END`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(rooms.id, roomId));
}

export async function freeRoom(db: Database, roomId: number): Promise<void> {
  await db
    .update(rooms)
    .set({
      occupied: sql`GREATEST(${rooms.occupied} - 1, 0)`,
      status: sql`CASE
        WHEN ${rooms.status} = 'occupied' AND ${rooms.occupied} - 1 < ${rooms.capacity} THEN 'available'
        ELSE ${rooms.status}
      END`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(rooms.id, roomId));
}

export async function hardDeleteApplication(db: Database, applicationId: number): Promise<void> {
  await db.delete(applications).where(eq(applications.id, applicationId));
}

export async function softDeleteApplication(db: Database, applicationId: number): Promise<void> {
  // Withdrawal ends the application: move it to the terminal `cancelled` status
  // and hide it from all lists. Only pending/accepted applications reach this
  // path (enforced by the routes against the state machine).
  await db
    .update(applications)
    .set({
      status: 'cancelled',
      deleted_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(applications.id, applicationId));
}

export async function confirmApplicationBooking(
  db: Database,
  applicationId: number,
  paymentMethod: string
): Promise<void> {
  await db.transaction(async tx => {
    await tx
      .update(applications)
      .set({
        status: 'confirmed',
        payment_method: paymentMethod,
        confirmed_at: sql`CURRENT_TIMESTAMP`,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(eq(applications.id, applicationId));
    await ensureDepositAccount(tx as unknown as Database, applicationId);
  });
}

export async function updateBoarderStatus(
  db: Database,
  boarderId: number,
  status: string
): Promise<void> {
  await db.update(users).set({ boarder_status: status }).where(eq(users.id, boarderId));
}

/**
 * Cancels the boarder's other live applications. Returns the roommate proposal
 * ids of cancelled joint applications so the caller can withdraw the partners.
 */
export async function cancelOtherBoarderApplications(
  db: Database,
  boarderId: number,
  applicationId: number
): Promise<number[]> {
  const rows = await db
    .update(applications)
    .set({
      status: 'cancelled',
      deleted_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(applications.boarder_id, boarderId),
        ne(applications.id, applicationId),
        inArray(applications.status, ['pending', 'accepted'])
      )
    )
    .returning({ roommate_proposal_id: applications.roommate_proposal_id });

  return rows.map(row => Number(row.roommate_proposal_id)).filter(id => id > 0);
}

export async function updateApplicationStatus(
  db: Database,
  applicationId: number,
  status: string
): Promise<void> {
  await db
    .update(applications)
    .set({
      status,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(applications.id, applicationId));
}

/**
 * Accepts a roommate room proposal and opens one pending application per
 * roommate in one transaction (issue #101). The inserts only run once the
 * proposal is accepted and never duplicate a member, so a double click is safe.
 * False when the proposal was no longer pending.
 */
export async function createLinkedApplications(
  db: Database,
  input: {
    proposalId: number;
    roomId: number;
    landlordId: number;
    message: string;
    boarderIds: number[];
  }
): Promise<boolean> {
  return await db.transaction(async tx => {
    const accepted = await tx
      .update(roommateRoomProposals)
      .set({
        status: 'accepted',
        responded_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(
        and(
          eq(roommateRoomProposals.id, input.proposalId),
          eq(roommateRoomProposals.status, 'pending')
        )
      )
      .returning({ id: roommateRoomProposals.id });

    if (accepted.length === 0) {
      return false;
    }

    for (const boarderId of input.boarderIds) {
      await tx.execute(sql`
        INSERT INTO applications
          (boarder_id, landlord_id, room_id, message, status, roommate_proposal_id)
        SELECT ${boarderId}, ${input.landlordId}, ${input.roomId}, ${input.message}, 'pending', ${input.proposalId}
        WHERE NOT EXISTS (
          SELECT 1 FROM applications
          WHERE roommate_proposal_id = ${input.proposalId} AND boarder_id = ${boarderId}
        )
      `);
    }

    return true;
  });
}

export async function verifyBoarderEmail(db: Database, boarderId: number): Promise<void> {
  await db
    .update(users)
    .set({ email_verified: true })
    .where(and(eq(users.id, boarderId), eq(users.email_verified, false)));
}

export async function createApplication(
  db: Database,
  input: CreateApplicationInput
): Promise<number> {
  const [row] = await db
    .insert(applications)
    .values({
      boarder_id: input.boarderId,
      landlord_id: input.landlordId,
      room_id: input.roomId,
      message: input.message,
      status: input.status,
    })
    .returning({ id: applications.id });
  const applicationId = Number(row?.id);

  if (!Number.isFinite(applicationId) || applicationId <= 0) {
    throw new Error('Application insert did not return an ID');
  }

  return applicationId;
}
