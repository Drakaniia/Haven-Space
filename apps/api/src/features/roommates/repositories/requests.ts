import { and, eq, isNull, or, sql, type SQL } from 'drizzle-orm';

import {
  messageThreads,
  roommateRequests,
  roommateRoomProposals,
  type Database,
} from '../../../db';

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

function pairCondition(a: number, b: number) {
  return or(
    and(eq(roommateRequests.sender_id, a), eq(roommateRequests.receiver_id, b)),
    and(eq(roommateRequests.sender_id, b), eq(roommateRequests.receiver_id, a))
  );
}

function activeLinkCondition() {
  return or(
    eq(roommateRequests.status, 'pending'),
    and(eq(roommateRequests.status, 'accepted'), isNull(roommateRequests.ended_at))
  );
}

export async function findRoommateRequest(
  db: Database,
  id: number
): Promise<RoommateRequestRow | null> {
  const [row] = await db
    .select()
    .from(roommateRequests)
    .where(eq(roommateRequests.id, id))
    .limit(1);

  return (row as RoommateRequestRow | undefined) ?? null;
}

/** The pending request or live connection between two users, if any. */
export async function findActivePairLink(
  db: Database,
  a: number,
  b: number
): Promise<RoommateRequestRow | null> {
  const [row] = await db
    .select()
    .from(roommateRequests)
    .where(and(pairCondition(a, b), activeLinkCondition()))
    .limit(1);

  return (row as RoommateRequestRow | undefined) ?? null;
}

export async function findActiveConnectionBetween(
  db: Database,
  a: number,
  b: number
): Promise<RoommateRequestRow | null> {
  const [row] = await db
    .select()
    .from(roommateRequests)
    .where(
      and(
        pairCondition(a, b),
        eq(roommateRequests.status, 'accepted'),
        isNull(roommateRequests.ended_at)
      )
    )
    .limit(1);

  return (row as RoommateRequestRow | undefined) ?? null;
}

export async function insertRoommateRequest(
  db: Database,
  input: { senderId: number; receiverId: number; message: string }
): Promise<number> {
  const [created] = await db
    .insert(roommateRequests)
    .values({
      sender_id: input.senderId,
      receiver_id: input.receiverId,
      message: input.message,
    })
    .returning({ id: roommateRequests.id });

  return Number(created?.id ?? 0);
}

/** Receiver accepts or rejects a pending request. False when it was not pending. */
export async function respondToRoommateRequest(
  db: Database,
  input: { id: number; receiverId: number; status: 'accepted' | 'rejected' }
): Promise<boolean> {
  const updated = await db
    .update(roommateRequests)
    .set({
      status: input.status,
      responded_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(roommateRequests.id, input.id),
        eq(roommateRequests.receiver_id, input.receiverId),
        eq(roommateRequests.status, 'pending')
      )
    )
    .returning({ id: roommateRequests.id });

  return updated.length > 0;
}

export async function cancelRoommateRequest(
  db: Database,
  input: { id: number; senderId: number }
): Promise<boolean> {
  const updated = await db
    .update(roommateRequests)
    .set({
      status: 'cancelled',
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(
      and(
        eq(roommateRequests.id, input.id),
        eq(roommateRequests.sender_id, input.senderId),
        eq(roommateRequests.status, 'pending')
      )
    )
    .returning({ id: roommateRequests.id });

  return updated.length > 0;
}

/** Either member ends a live connection; pending room proposals die with it. */
export async function endRoommateConnection(
  db: Database,
  input: { id: number; userId: number }
): Promise<boolean> {
  return await db.transaction(async tx => {
    const ended = await tx
      .update(roommateRequests)
      .set({
        ended_at: sql`CURRENT_TIMESTAMP`,
        ended_by: input.userId,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(
        and(
          eq(roommateRequests.id, input.id),
          eq(roommateRequests.status, 'accepted'),
          isNull(roommateRequests.ended_at),
          or(
            eq(roommateRequests.sender_id, input.userId),
            eq(roommateRequests.receiver_id, input.userId)
          )
        )
      )
      .returning({ id: roommateRequests.id });

    if (ended.length === 0) {
      return false;
    }

    await tx
      .update(roommateRoomProposals)
      .set({
        status: 'cancelled',
        responded_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(
        and(
          eq(roommateRoomProposals.connection_id, input.id),
          eq(roommateRoomProposals.status, 'pending')
        )
      );

    return true;
  });
}

/** Withdraws any pending request between two users, in either direction (on block). */
export async function cancelPendingRequestsBetween(
  db: Database,
  a: number,
  b: number
): Promise<void> {
  await db
    .update(roommateRequests)
    .set({
      status: 'cancelled',
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(pairCondition(a, b), eq(roommateRequests.status, 'pending')));
}

function linkSelect(userId: number, where: SQL): SQL {
  return sql`
    SELECT rr.*,
           cp.user_id AS counterpart_id,
           cp.display_name AS counterpart_name,
           CASE WHEN cp.show_photo = true THEN COALESCE(NULLIF(cu.avatar_url, ''), cu.google_picture) END
             AS counterpart_photo,
           cp.preferred_city AS counterpart_city,
           cp.occupation_type AS counterpart_occupation,
           cp.gender AS counterpart_gender,
           (
             SELECT t.id FROM message_threads t
             WHERE t.kind = 'roommate'
               AND t.landlord_id = LEAST(rr.sender_id, rr.receiver_id)
               AND t.boarder_id = GREATEST(rr.sender_id, rr.receiver_id)
             LIMIT 1
           ) AS thread_id
    FROM roommate_requests rr
    JOIN users cu ON cu.id = CASE WHEN rr.sender_id = ${userId} THEN rr.receiver_id ELSE rr.sender_id END
    LEFT JOIN roommate_profiles cp ON cp.user_id = cu.id
    WHERE (rr.sender_id = ${userId} OR rr.receiver_id = ${userId}) AND ${where}
    ORDER BY rr.updated_at DESC, rr.id DESC
  `;
}

/** Incoming and outgoing requests, newest first (pending plus the last 50 decided). */
export async function listRoommateRequestsForUser(
  db: Database,
  userId: number
): Promise<RoommateLinkRow[]> {
  const result = await db.execute(sql`
    ${linkSelect(userId, sql`rr.status <> 'accepted'`)}
    LIMIT 100
  `);

  return (result.rows as unknown as RoommateLinkRow[]) ?? [];
}

export async function listConnectionsForUser(
  db: Database,
  userId: number
): Promise<RoommateLinkRow[]> {
  const result = await db.execute(
    linkSelect(userId, sql`rr.status = 'accepted' AND rr.ended_at IS NULL`)
  );

  return (result.rows as unknown as RoommateLinkRow[]) ?? [];
}

/** Every pending request or live connection the viewer has, keyed by the other user. */
export async function listActiveLinksForUser(
  db: Database,
  userId: number
): Promise<Map<number, RoommateRequestRow>> {
  const rows = (await db
    .select()
    .from(roommateRequests)
    .where(
      and(
        or(eq(roommateRequests.sender_id, userId), eq(roommateRequests.receiver_id, userId)),
        activeLinkCondition()
      )
    )) as RoommateRequestRow[];

  return new Map(
    rows.map(row => [row.sender_id === userId ? row.receiver_id : row.sender_id, row])
  );
}

/** The roommate thread for a pair, if one was ever opened. */
export async function findRoommateThreadId(
  db: Database,
  a: number,
  b: number
): Promise<number | null> {
  const [row] = await db
    .select({ id: messageThreads.id })
    .from(messageThreads)
    .where(
      and(
        eq(messageThreads.kind, 'roommate'),
        eq(messageThreads.landlord_id, Math.min(a, b)),
        eq(messageThreads.boarder_id, Math.max(a, b))
      )
    )
    .limit(1);

  return row ? Number(row.id) : null;
}
