/**
 * Roommate requests and connections (issue #101). An accepted request *is* the
 * connection; ending it stamps `ended_at`. Every state change is a conditional
 * UPDATE so two racing clicks cannot both win.
 */
export type RoommateRequestStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';

export interface RoommateRequestRow {
  id: number;
  sender_id: number;
  receiver_id: number;
  message: string;
  status: RoommateRequestStatus;
  responded_at: string | null;
  ended_at: string | null;
  ended_by: number | null;
  created_at: string;
  updated_at: string;
}

/** A request or connection joined with the other person's public card fields. */
export interface RoommateLinkRow extends RoommateRequestRow {
  counterpart_id: number;
  counterpart_name: string | null;
  counterpart_photo: string | null;
  counterpart_city: string | null;
  counterpart_occupation: string | null;
  counterpart_gender: string | null;
  thread_id: number | null;
}

const activeLinkClause = `(status = 'pending' OR (status = 'accepted' AND ended_at IS NULL))`;

const pairClause = `((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))`;

export async function findRoommateRequest(
  db: D1Database,
  id: number
): Promise<RoommateRequestRow | null> {
  return await db
    .prepare('SELECT * FROM roommate_requests WHERE id = ?')
    .bind(id)
    .first<RoommateRequestRow>();
}

/** The pending request or live connection between two users, if any. */
export async function findActivePairLink(
  db: D1Database,
  a: number,
  b: number
): Promise<RoommateRequestRow | null> {
  return await db
    .prepare(`SELECT * FROM roommate_requests WHERE ${pairClause} AND ${activeLinkClause}`)
    .bind(a, b, b, a)
    .first<RoommateRequestRow>();
}

export async function findActiveConnectionBetween(
  db: D1Database,
  a: number,
  b: number
): Promise<RoommateRequestRow | null> {
  return await db
    .prepare(
      `
        SELECT * FROM roommate_requests
        WHERE ${pairClause} AND status = 'accepted' AND ended_at IS NULL
      `
    )
    .bind(a, b, b, a)
    .first<RoommateRequestRow>();
}

export async function insertRoommateRequest(
  db: D1Database,
  input: { senderId: number; receiverId: number; message: string }
): Promise<number> {
  const result = await db
    .prepare('INSERT INTO roommate_requests (sender_id, receiver_id, message) VALUES (?, ?, ?)')
    .bind(input.senderId, input.receiverId, input.message)
    .run();

  return Number(result.meta.last_row_id);
}

/** Receiver accepts or rejects a pending request. False when it was not pending. */
export async function respondToRoommateRequest(
  db: D1Database,
  input: { id: number; receiverId: number; status: 'accepted' | 'rejected' }
): Promise<boolean> {
  const result = await db
    .prepare(
      `
        UPDATE roommate_requests
        SET status = ?, responded_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND receiver_id = ? AND status = 'pending'
      `
    )
    .bind(input.status, input.id, input.receiverId)
    .run();

  return Number(result.meta.changes ?? 0) > 0;
}

export async function cancelRoommateRequest(
  db: D1Database,
  input: { id: number; senderId: number }
): Promise<boolean> {
  const result = await db
    .prepare(
      `
        UPDATE roommate_requests
        SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND sender_id = ? AND status = 'pending'
      `
    )
    .bind(input.id, input.senderId)
    .run();

  return Number(result.meta.changes ?? 0) > 0;
}

/** Either member ends a live connection; pending room proposals die with it. */
export async function endRoommateConnection(
  db: D1Database,
  input: { id: number; userId: number }
): Promise<boolean> {
  const [ended] = await db.batch([
    db
      .prepare(
        `
          UPDATE roommate_requests
          SET ended_at = CURRENT_TIMESTAMP, ended_by = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'accepted' AND ended_at IS NULL
            AND (sender_id = ? OR receiver_id = ?)
        `
      )
      .bind(input.userId, input.id, input.userId, input.userId),
    db
      .prepare(
        `
          UPDATE roommate_room_proposals
          SET status = 'cancelled', responded_at = CURRENT_TIMESTAMP
          WHERE connection_id = ? AND status = 'pending'
            AND EXISTS (SELECT 1 FROM roommate_requests WHERE id = ? AND ended_at IS NOT NULL)
        `
      )
      .bind(input.id, input.id),
  ]);

  return Number(ended.meta.changes ?? 0) > 0;
}

/** Withdraws any pending request between two users, in either direction (on block). */
export async function cancelPendingRequestsBetween(
  db: D1Database,
  a: number,
  b: number
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE roommate_requests
        SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
        WHERE ${pairClause} AND status = 'pending'
      `
    )
    .bind(a, b, b, a)
    .run();
}

function linkSelect(where: string): string {
  return `
    SELECT rr.*,
           cp.user_id AS counterpart_id,
           cp.display_name AS counterpart_name,
           CASE WHEN cp.show_photo = 1 THEN COALESCE(NULLIF(cu.avatar_url, ''), cu.google_picture) END
             AS counterpart_photo,
           cp.preferred_city AS counterpart_city,
           cp.occupation_type AS counterpart_occupation,
           cp.gender AS counterpart_gender,
           (
             SELECT t.id FROM message_threads t
             WHERE t.kind = 'roommate'
               AND t.landlord_id = min(rr.sender_id, rr.receiver_id)
               AND t.boarder_id = max(rr.sender_id, rr.receiver_id)
           ) AS thread_id
    FROM roommate_requests rr
    JOIN users cu ON cu.id = CASE WHEN rr.sender_id = ? THEN rr.receiver_id ELSE rr.sender_id END
    LEFT JOIN roommate_profiles cp ON cp.user_id = cu.id
    WHERE (rr.sender_id = ? OR rr.receiver_id = ?) AND ${where}
    ORDER BY rr.updated_at DESC, rr.id DESC
  `;
}

/** Incoming and outgoing requests, newest first (pending plus the last 50 decided). */
export async function listRoommateRequestsForUser(
  db: D1Database,
  userId: number
): Promise<RoommateLinkRow[]> {
  const result = await db
    .prepare(`${linkSelect("rr.status <> 'accepted'")} LIMIT 100`)
    .bind(userId, userId, userId)
    .all<RoommateLinkRow>();

  return result.results ?? [];
}

export async function listConnectionsForUser(
  db: D1Database,
  userId: number
): Promise<RoommateLinkRow[]> {
  const result = await db
    .prepare(linkSelect("rr.status = 'accepted' AND rr.ended_at IS NULL"))
    .bind(userId, userId, userId)
    .all<RoommateLinkRow>();

  return result.results ?? [];
}

/** Every pending request or live connection the viewer has, keyed by the other user. */
export async function listActiveLinksForUser(
  db: D1Database,
  userId: number
): Promise<Map<number, RoommateRequestRow>> {
  const result = await db
    .prepare(
      `
        SELECT * FROM roommate_requests
        WHERE (sender_id = ? OR receiver_id = ?) AND ${activeLinkClause}
      `
    )
    .bind(userId, userId)
    .all<RoommateRequestRow>();

  return new Map(
    (result.results ?? []).map(row => [
      row.sender_id === userId ? row.receiver_id : row.sender_id,
      row,
    ])
  );
}

/** The roommate thread for a pair, if one was ever opened. */
export async function findRoommateThreadId(
  db: D1Database,
  a: number,
  b: number
): Promise<number | null> {
  const row = await db
    .prepare(
      `
        SELECT id FROM message_threads
        WHERE kind = 'roommate' AND landlord_id = ? AND boarder_id = ?
      `
    )
    .bind(Math.min(a, b), Math.max(a, b))
    .first<{ id: number }>();

  return row ? Number(row.id) : null;
}
