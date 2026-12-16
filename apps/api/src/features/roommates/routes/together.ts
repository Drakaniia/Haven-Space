import type { Hono } from 'hono';

import { pgErrorCode, type Database } from '../../../db';
import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { HttpError, jsonResponse } from '../../../lib/http';
import { readJsonObject } from '../../../lib/validation';
import {
  createLinkedApplications,
  hardDeleteApplication,
} from '../../applications/repositories/application-writes';
import { findExistingApplicationForRoom } from '../../applications/repositories/applications';
import { isNotificationMuted } from '../../account/repositories/notification-preferences';
import { insertNotification } from '../../payments/repositories/notify';
import {
  closeRoomProposal,
  findPendingProposalForRoom,
  findRoomForPair,
  findRoomProposal,
  findRoommateProfile,
  insertRoomProposal,
  listRoomProposals,
  listRoomsForPair,
  type RoommateProfileRow,
} from '../repositories';
import { requireConnection } from './requests';
import { requireBoarder, requireRouteId } from './shared';

const ROOMMATE_ROUTE = '/boarder/roommates';

async function pairProfiles(
  db: Database,
  userId: number,
  otherId: number
): Promise<[RoommateProfileRow, RoommateProfileRow]> {
  const [mine, theirs] = await Promise.all([
    findRoommateProfile(db, userId),
    findRoommateProfile(db, otherId),
  ]);

  if (!mine || !theirs) {
    throw new HttpError(409, 'Both roommates need a roommate profile', {
      code: 'profile_required',
    });
  }

  return [mine, theirs];
}

/** A pending proposal the caller can act on, with its live connection. */
async function requireProposal(db: Database, id: number, userId: number) {
  const proposal = await findRoomProposal(db, id);

  if (!proposal) {
    throw new HttpError(404, 'Room proposal not found');
  }

  const connection = await requireConnection(db, proposal.connection_id, userId);

  if (proposal.status !== 'pending') {
    throw new HttpError(409, 'This room proposal is no longer pending', { code: 'not_pending' });
  }

  return { proposal, connection };
}

/**
 * Find a Room Together (issue #101 §8). Connected roommates browse rooms with
 * two free slots that both genders may book, propose one, and only when the
 * other roommate accepts are the two linked applications created.
 */
export function registerTogetherRoutes(routes: Hono<{ Bindings: Env }>) {
  routes.get('/api/roommates/connections/:id/rooms', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const connection = await requireConnection(db, requireRouteId(c.req.param('id')), user.user_id);
    const [mine, theirs] = await pairProfiles(db, user.user_id, connection.other_id);
    const city = (c.req.query('city') ?? '').trim().slice(0, 80) || null;
    const rooms = await listRoomsForPair(db, {
      genders: [mine.gender, theirs.gender],
      cities: [mine.preferred_city, theirs.preferred_city],
      maxPrice: Math.min(mine.budget_max, theirs.budget_max),
      city,
    });

    return jsonResponse({
      data: rooms.map(room => ({
        ...room,
        free_slots: room.capacity - room.occupied,
        within_both_budgets: room.price <= Math.min(mine.budget_max, theirs.budget_max),
      })),
    });
  });

  routes.get('/api/roommates/connections/:id/proposals', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const id = requireRouteId(c.req.param('id'));
    await requireConnection(db, id, user.user_id);

    const proposals = await listRoomProposals(db, id);
    return jsonResponse({
      data: proposals.map(proposal => ({
        ...proposal,
        proposed_by_me: proposal.proposed_by === user.user_id,
      })),
    });
  });

  routes.post('/api/roommates/connections/:id/proposals', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const connectionId = requireRouteId(c.req.param('id'));
    const connection = await requireConnection(db, connectionId, user.user_id);
    const body = await readJsonObject(c.req.raw);
    const roomId = Number(body.room_id);
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!Number.isInteger(roomId) || roomId <= 0) {
      throw new HttpError(422, 'room_id is required');
    }

    if (message.length > 1000) {
      throw new HttpError(422, 'Message must be at most 1000 characters');
    }

    const [mine, theirs] = await pairProfiles(db, user.user_id, connection.other_id);

    if (!(await findRoomForPair(db, roomId, [mine.gender, theirs.gender]))) {
      throw new HttpError(422, 'This room cannot take both of you right now', {
        code: 'room_unavailable',
      });
    }

    if (await findPendingProposalForRoom(db, connectionId, roomId)) {
      throw new HttpError(409, 'This room is already proposed', { code: 'duplicate_proposal' });
    }

    let id: number;

    try {
      id = await insertRoomProposal(db, {
        connectionId,
        roomId,
        proposedBy: user.user_id,
        message,
      });
    } catch (error) {
      if (pgErrorCode(error) === '23505') {
        throw new HttpError(409, 'This room is already proposed', { code: 'duplicate_proposal' });
      }

      throw error;
    }

    await insertNotification(db, {
      userId: connection.other_id,
      type: 'roommate_room_proposal',
      title: 'Room proposal from your roommate',
      message: `${mine.display_name} suggested a room for the two of you. Review it before anything is sent.`,
      metadata: { route: ROOMMATE_ROUTE, proposal_id: id, connection_id: connectionId },
    });

    return jsonResponse({ data: { id, status: 'pending' } }, 201);
  });

  /**
   * Both roommates agree: the non-proposer accepts and one pending application
   * per roommate is created, linked by the proposal id. Never automatic.
   */
  routes.post('/api/roommates/proposals/:id/accept', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const id = requireRouteId(c.req.param('id'));
    const { proposal, connection } = await requireProposal(db, id, user.user_id);

    if (proposal.proposed_by === user.user_id) {
      throw new HttpError(403, 'Your roommate has to accept this proposal', {
        code: 'own_proposal',
      });
    }

    const [mine, theirs] = await pairProfiles(db, user.user_id, connection.other_id);
    const room = await findRoomForPair(db, proposal.room_id, [mine.gender, theirs.gender]);

    if (!room) {
      throw new HttpError(422, 'This room can no longer take both of you', {
        code: 'room_unavailable',
      });
    }

    const memberIds = [proposal.proposed_by, user.user_id];

    for (const memberId of memberIds) {
      const existing = await findExistingApplicationForRoom(db, memberId, room.room_id);

      if (existing && existing.deleted_at === null) {
        throw new HttpError(
          409,
          memberId === user.user_id
            ? 'You already applied to this room. Withdraw that application first.'
            : 'Your roommate already applied to this room individually.',
          { code: 'already_applied' }
        );
      }

      // Same rule as a solo re-apply: a withdrawn application gives way.
      if (existing) {
        await hardDeleteApplication(db, existing.id);
      }
    }

    const message =
      proposal.message ||
      `Joint application from roommates ${theirs.display_name} and ${mine.display_name}.`;

    if (
      !(await createLinkedApplications(db, {
        proposalId: id,
        roomId: room.room_id,
        landlordId: room.landlord_id,
        message,
        boarderIds: memberIds,
      }))
    ) {
      throw new HttpError(409, 'This room proposal is no longer pending', { code: 'not_pending' });
    }

    await insertNotification(db, {
      userId: proposal.proposed_by,
      type: 'roommate_applied',
      title: 'Joint application sent',
      message: `${mine.display_name} accepted your room proposal. Your joint application for ${room.property_title} is now with the landlord.`,
      metadata: { route: '/boarder/applications', proposal_id: id },
    });

    if (!(await isNotificationMuted(db, room.landlord_id, 'new_application'))) {
      await insertNotification(db, {
        userId: room.landlord_id,
        type: 'new_application',
        title: 'New joint application',
        message: `Two roommates applied together for ${room.property_title}.`,
        metadata: { proposal_id: id, room_id: room.room_id },
      });
    }

    return jsonResponse({ data: { id, status: 'accepted' } });
  });

  for (const action of ['decline', 'cancel'] as const) {
    routes.post(`/api/roommates/proposals/:id/${action}`, async c => {
      const db = requireDb(c.env);
      const user = await requireBoarder(c);
      const id = requireRouteId(c.req.param('id'));
      const { proposal, connection } = await requireProposal(db, id, user.user_id);
      const mineToCancel = proposal.proposed_by === user.user_id;

      if ((action === 'cancel') !== mineToCancel) {
        throw new HttpError(
          403,
          action === 'cancel'
            ? 'Only the roommate who proposed the room can cancel it'
            : 'You cannot decline your own proposal; cancel it instead'
        );
      }

      const status = action === 'cancel' ? 'cancelled' : 'declined';

      if (!(await closeRoomProposal(db, id, status))) {
        throw new HttpError(409, 'This room proposal is no longer pending', {
          code: 'not_pending',
        });
      }

      if (action === 'decline') {
        await insertNotification(db, {
          userId: connection.other_id,
          type: 'roommate_room_declined',
          title: 'Room proposal declined',
          message: 'Your roommate declined the room you proposed.',
          metadata: { route: ROOMMATE_ROUTE, proposal_id: id },
        });
      }

      return jsonResponse({ data: { id, status } });
    });
  }
}
