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
export async function occupyRoom(db: D1Database, roomId: number): Promise<void> {
  await db
    .prepare(
      `
        UPDATE rooms
        SET occupied = occupied + 1,
            status = CASE
              WHEN occupied + 1 >= capacity AND status != 'maintenance' THEN 'occupied'
              ELSE status
            END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(roomId)
    .run();
}

export async function freeRoom(db: D1Database, roomId: number): Promise<void> {
  await db
    .prepare(
      `
        UPDATE rooms
        SET occupied = MAX(occupied - 1, 0),
            status = CASE
              WHEN status = 'occupied' AND occupied - 1 < capacity THEN 'available'
              ELSE status
            END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(roomId)
    .run();
}

export async function hardDeleteApplication(db: D1Database, applicationId: number): Promise<void> {
  await db.prepare('DELETE FROM applications WHERE id = ?').bind(applicationId).run();
}

export async function softDeleteApplication(db: D1Database, applicationId: number): Promise<void> {
  // Withdrawal ends the application: move it to the terminal `cancelled` status
  // and hide it from all lists. Only pending/accepted applications reach this
  // path (enforced by the routes against the state machine).
  await db
    .prepare(
      `
        UPDATE applications
        SET status = 'cancelled',
            deleted_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(applicationId)
    .run();
}

export async function confirmApplicationBooking(
  db: D1Database,
  applicationId: number,
  paymentMethod: string
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE applications
        SET status = 'confirmed',
            payment_method = ?,
            confirmed_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(paymentMethod, applicationId)
    .run();
}

export async function updateBoarderStatus(
  db: D1Database,
  boarderId: number,
  status: string
): Promise<void> {
  await db
    .prepare('UPDATE users SET boarder_status = ? WHERE id = ?')
    .bind(status, boarderId)
    .run();
}

/**
 * Cancels the boarder's other live applications. Returns the roommate proposal
 * ids of cancelled joint applications so the caller can withdraw the partners.
 */
export async function cancelOtherBoarderApplications(
  db: D1Database,
  boarderId: number,
  applicationId: number
): Promise<number[]> {
  const result = await db
    .prepare(
      `
        UPDATE applications
        SET status = ?,
            deleted_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE boarder_id = ?
          AND id != ?
          AND status IN (?, ?)
        RETURNING roommate_proposal_id
      `
    )
    .bind('cancelled', boarderId, applicationId, 'pending', 'accepted')
    .all<{ roommate_proposal_id: number | null }>();

  return (result.results ?? []).map(row => Number(row.roommate_proposal_id)).filter(id => id > 0);
}

export async function updateApplicationStatus(
  db: D1Database,
  applicationId: number,
  status: string
): Promise<void> {
  await db
    .prepare('UPDATE applications SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .bind(status, applicationId)
    .run();
}

/**
 * Accepts a roommate room proposal and opens one pending application per
 * roommate in one transaction (issue #101). The inserts only run once the
 * proposal is accepted and never duplicate a member, so a double click is safe.
 * False when the proposal was no longer pending.
 */
export async function createLinkedApplications(
  db: D1Database,
  input: {
    proposalId: number;
    roomId: number;
    landlordId: number;
    message: string;
    boarderIds: number[];
  }
): Promise<boolean> {
  const [accepted] = await db.batch([
    db
      .prepare(
        `
          UPDATE roommate_room_proposals
          SET status = 'accepted', responded_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'pending'
        `
      )
      .bind(input.proposalId),
    ...input.boarderIds.map(boarderId =>
      db
        .prepare(
          `
            INSERT INTO applications
              (boarder_id, landlord_id, room_id, message, status, roommate_proposal_id)
            SELECT ?, ?, ?, ?, 'pending', ?
            WHERE EXISTS (
                SELECT 1 FROM roommate_room_proposals WHERE id = ? AND status = 'accepted'
              )
              AND NOT EXISTS (
                SELECT 1 FROM applications
                WHERE roommate_proposal_id = ? AND boarder_id = ?
              )
          `
        )
        .bind(
          boarderId,
          input.landlordId,
          input.roomId,
          input.message,
          input.proposalId,
          input.proposalId,
          input.proposalId,
          boarderId
        )
    ),
  ]);

  return Number(accepted.meta.changes ?? 0) > 0;
}

export async function verifyBoarderEmail(db: D1Database, boarderId: number): Promise<void> {
  await db
    .prepare('UPDATE users SET email_verified = 1 WHERE id = ? AND email_verified = 0')
    .bind(boarderId)
    .run();
}

export async function createApplication(
  db: D1Database,
  input: CreateApplicationInput
): Promise<number> {
  const result = await db
    .prepare(
      `
        INSERT INTO applications (boarder_id, landlord_id, room_id, message, status)
        VALUES (?, ?, ?, ?, ?)
      `
    )
    .bind(input.boarderId, input.landlordId, input.roomId, input.message, input.status)
    .run();
  const applicationId = Number(result.meta.last_row_id);

  if (!Number.isFinite(applicationId) || applicationId <= 0) {
    throw new Error('Application insert did not return an ID');
  }

  return applicationId;
}
