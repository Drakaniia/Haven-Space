import type { Hono } from 'hono';

import { pgErrorCode, type Database } from '../../../db';
import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { HttpError, jsonResponse } from '../../../lib/http';
import { computeMatch } from '../roommate-match';
import { readJsonObject } from '../../../lib/validation';
import { insertMessageThread } from '../../messages/repositories/messages';
import { insertNotification } from '../../payments/repositories/notify';
import {
  canReceiveRequests,
  cancelRoommateRequest,
  endRoommateConnection,
  findActivePairLink,
  findRoommateProfile,
  findRoommateRequest,
  findRoommateThreadId,
  insertRoommateRequest,
  isBlockedEitherWay,
  listConnectionsForUser,
  listRoommateRequestsForUser,
  respondToRoommateRequest,
  type RoommateLinkRow,
  type RoommateRequestRow,
} from '../repositories';
import { requireBoarder, requireOwnProfile, requireRouteId } from './shared';

const ROOMMATE_ROUTE = '/boarder/roommates';

function linkPayload(row: RoommateLinkRow, viewerId: number) {
  return {
    id: row.id,
    status: row.status,
    direction: row.sender_id === viewerId ? 'outgoing' : 'incoming',
    message: row.message,
    created_at: row.created_at,
    responded_at: row.responded_at,
    ended_at: row.ended_at,
    thread_id: row.thread_id,
    counterpart: {
      user_id: row.counterpart_id,
      display_name: row.counterpart_name ?? 'Boarder',
      photo_url: row.counterpart_photo,
      preferred_city: row.counterpart_city,
      occupation_type: row.counterpart_occupation,
    },
  };
}

async function displayName(db: Database, userId: number): Promise<string> {
  return (await findRoommateProfile(db, userId))?.display_name ?? 'A boarder';
}

function notify(
  db: Database,
  userId: number,
  type: string,
  title: string,
  message: string,
  metadata: Record<string, unknown>
) {
  return insertNotification(db, {
    userId,
    type,
    title,
    message,
    metadata: { route: ROOMMATE_ROUTE, ...metadata },
  });
}

/** The live connection the caller belongs to, or 404. */
export async function requireConnection(
  db: Database,
  id: number,
  userId: number
): Promise<RoommateRequestRow & { other_id: number }> {
  const row = await findRoommateRequest(db, id);

  if (
    !row ||
    row.status !== 'accepted' ||
    row.ended_at ||
    (row.sender_id !== userId && row.receiver_id !== userId)
  ) {
    throw new HttpError(404, 'Roommate connection not found');
  }

  return { ...row, other_id: row.sender_id === userId ? row.receiver_id : row.sender_id };
}

export function registerRequestRoutes(routes: Hono<{ Bindings: Env }>) {
  routes.get('/api/roommates/requests', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const rows = await listRoommateRequestsForUser(db, user.user_id);

    return jsonResponse({ data: rows.map(row => linkPayload(row, user.user_id)) });
  });

  /** Send a request (issue #101 §6): no self, no inactive target, no blocks, no duplicates. */
  routes.post('/api/roommates/requests', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const body = await readJsonObject(c.req.raw);
    const receiverId = Number(body.receiver_id);
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!Number.isInteger(receiverId) || receiverId <= 0) {
      throw new HttpError(422, 'receiver_id is required');
    }

    if (receiverId === user.user_id) {
      throw new HttpError(422, 'You cannot send a roommate request to yourself', {
        code: 'self_request',
      });
    }

    if (message.length > 500) {
      throw new HttpError(422, 'Message must be at most 500 characters');
    }

    const sender = await requireOwnProfile(db, user.user_id);
    const receiver = await findRoommateProfile(db, receiverId);

    // Blocked, hidden, inactive and undiscoverable look the same as missing.
    if (
      !receiver ||
      !receiver.is_discoverable ||
      receiver.availability_status === 'not_looking' ||
      !(await canReceiveRequests(db, receiverId)) ||
      (await isBlockedEitherWay(db, user.user_id, receiverId))
    ) {
      throw new HttpError(404, 'This boarder is not accepting roommate requests', {
        code: 'receiver_unavailable',
      });
    }

    if (!computeMatch(sender, receiver).eligible) {
      throw new HttpError(422, 'Your preferences or theirs rule this match out', {
        code: 'not_eligible',
      });
    }

    if (await findActivePairLink(db, user.user_id, receiverId)) {
      throw new HttpError(
        409,
        'You already have a pending request or connection with this boarder',
        {
          code: 'duplicate_request',
        }
      );
    }

    let id: number;

    try {
      id = await insertRoommateRequest(db, { senderId: user.user_id, receiverId, message });
    } catch (error) {
      // The partial unique index catches a race between two simultaneous sends.
      if (pgErrorCode(error) === '23505') {
        throw new HttpError(
          409,
          'You already have a pending request or connection with this boarder',
          {
            code: 'duplicate_request',
          }
        );
      }

      throw error;
    }

    await notify(
      db,
      receiverId,
      'roommate_request',
      'New roommate request',
      `${sender.display_name} wants to be your roommate.`,
      { request_id: id }
    );

    return jsonResponse({ data: { id, status: 'pending' } }, 201);
  });

  for (const action of ['accept', 'reject'] as const) {
    routes.post(`/api/roommates/requests/:id/${action}`, async c => {
      const db = requireDb(c.env);
      const user = await requireBoarder(c);
      const id = requireRouteId(c.req.param('id'));
      const request = await findRoommateRequest(db, id);

      if (!request || request.receiver_id !== user.user_id) {
        throw new HttpError(404, 'Roommate request not found');
      }

      if (action === 'accept') {
        await requireOwnProfile(db, user.user_id);

        if (await isBlockedEitherWay(db, request.sender_id, user.user_id)) {
          throw new HttpError(409, 'This request can no longer be accepted');
        }
      }

      const status = action === 'accept' ? 'accepted' : 'rejected';

      if (!(await respondToRoommateRequest(db, { id, receiverId: user.user_id, status }))) {
        throw new HttpError(409, 'This request is no longer pending', { code: 'not_pending' });
      }

      const name = await displayName(db, user.user_id);
      await notify(
        db,
        request.sender_id,
        action === 'accept' ? 'roommate_accepted' : 'roommate_rejected',
        action === 'accept' ? 'Roommate request accepted' : 'Roommate request declined',
        action === 'accept'
          ? `${name} accepted your roommate request. You can now message each other.`
          : `${name} declined your roommate request.`,
        { request_id: id }
      );

      return jsonResponse({ data: { id, status } });
    });
  }

  routes.post('/api/roommates/requests/:id/cancel', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const id = requireRouteId(c.req.param('id'));
    const request = await findRoommateRequest(db, id);

    if (!request || request.sender_id !== user.user_id) {
      throw new HttpError(404, 'Roommate request not found');
    }

    if (!(await cancelRoommateRequest(db, { id, senderId: user.user_id }))) {
      throw new HttpError(409, 'This request is no longer pending', { code: 'not_pending' });
    }

    await notify(
      db,
      request.receiver_id,
      'roommate_cancelled',
      'Roommate request withdrawn',
      `${await displayName(db, user.user_id)} withdrew their roommate request.`,
      { request_id: id }
    );

    return jsonResponse({ data: { id, status: 'cancelled' } });
  });

  routes.get('/api/roommates/connections', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const rows = await listConnectionsForUser(db, user.user_id);

    return jsonResponse({ data: rows.map(row => linkPayload(row, user.user_id)) });
  });

  /** Disconnect (issue #101 §7). The thread stays readable but closes for sending. */
  routes.delete('/api/roommates/connections/:id', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const id = requireRouteId(c.req.param('id'));
    const connection = await requireConnection(db, id, user.user_id);

    if (!(await endRoommateConnection(db, { id, userId: user.user_id }))) {
      throw new HttpError(409, 'This connection has already ended');
    }

    await notify(
      db,
      connection.other_id,
      'roommate_disconnected',
      'Roommate connection ended',
      `${await displayName(db, user.user_id)} ended your roommate connection.`,
      { request_id: id }
    );

    return jsonResponse({ data: { id, ended: true } });
  });

  /**
   * Opens (or returns) the pair's thread in the existing inbox. Only a live
   * connection can open one; the lower user id fills the landlord slot.
   */
  routes.post('/api/roommates/connections/:id/thread', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const connection = await requireConnection(db, requireRouteId(c.req.param('id')), user.user_id);
    const existing = await findRoommateThreadId(db, user.user_id, connection.other_id);

    if (existing) {
      return jsonResponse({ data: { thread_id: existing } });
    }

    try {
      const threadId = await insertMessageThread(db, {
        landlordId: Math.min(user.user_id, connection.other_id),
        boarderId: Math.max(user.user_id, connection.other_id),
        propertyId: null,
        createdBy: user.user_id,
        kind: 'roommate',
      });

      return jsonResponse({ data: { thread_id: threadId } }, 201);
    } catch (error) {
      // Both roommates clicked Message at once: the pair index kept one thread.
      const raced = await findRoommateThreadId(db, user.user_id, connection.other_id);

      if (raced) {
        return jsonResponse({ data: { thread_id: raced } });
      }

      throw error;
    }
  });
}
