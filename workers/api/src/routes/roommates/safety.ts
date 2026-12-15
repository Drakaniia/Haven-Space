import type { Hono } from 'hono';

import type { Env } from '../../env';
import { requireD1 } from '../../lib/d1';
import { HttpError, jsonResponse } from '../../lib/http';
import { readJsonObject } from '../../lib/validation';
import {
  cancelPendingRequestsBetween,
  deleteRoommateBlock,
  endRoommateConnection,
  findActiveConnectionBetween,
  insertRoommateBlock,
  insertRoommateReport,
  listRoommateBlocks,
  ROOMMATE_REPORT_REASONS,
  type RoommateReportReason,
} from '../../repositories/roommates';
import { requireBoarder, requireRouteId } from './shared';

function targetUserId(value: unknown, selfId: number): number {
  const id = Number(value);

  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(422, 'user_id is required');
  }

  if (id === selfId) {
    throw new HttpError(422, 'You cannot do this to yourself');
  }

  return id;
}

/** Block and report (issue #101 §10). */
export function registerSafetyRoutes(routes: Hono<{ Bindings: Env }>) {
  routes.get('/api/roommates/blocks', async c => {
    const db = requireD1(c.env);
    const user = await requireBoarder(c);

    return jsonResponse({ data: await listRoommateBlocks(db, user.user_id) });
  });

  /**
   * Blocking hides both people from each other, withdraws pending requests and
   * ends a live connection, silently: the blocked person is not notified.
   */
  routes.post('/api/roommates/blocks', async c => {
    const db = requireD1(c.env);
    const user = await requireBoarder(c);
    const body = await readJsonObject(c.req.raw);
    const blockedId = targetUserId(body.user_id, user.user_id);

    await insertRoommateBlock(db, user.user_id, blockedId);
    await cancelPendingRequestsBetween(db, user.user_id, blockedId);

    const connection = await findActiveConnectionBetween(db, user.user_id, blockedId);

    if (connection) {
      await endRoommateConnection(db, { id: connection.id, userId: user.user_id });
    }

    return jsonResponse({ data: { blocked_id: blockedId } }, 201);
  });

  routes.delete('/api/roommates/blocks/:userId', async c => {
    const db = requireD1(c.env);
    const user = await requireBoarder(c);
    const blockedId = requireRouteId(c.req.param('userId'));

    await deleteRoommateBlock(db, user.user_id, blockedId);

    return jsonResponse({ data: { blocked_id: blockedId, unblocked: true } });
  });

  routes.post('/api/roommates/reports', async c => {
    const db = requireD1(c.env);
    const user = await requireBoarder(c);
    const body = await readJsonObject(c.req.raw);
    const reportedId = targetUserId(body.user_id, user.user_id);
    const reason = body.reason as RoommateReportReason;
    const details = typeof body.details === 'string' ? body.details.trim() : '';

    if (!ROOMMATE_REPORT_REASONS.includes(reason)) {
      throw new HttpError(422, `reason must be one of: ${ROOMMATE_REPORT_REASONS.join(', ')}`);
    }

    if (details.length > 1000) {
      throw new HttpError(422, 'Details must be at most 1000 characters');
    }

    if (reason === 'other' && !details) {
      throw new HttpError(422, 'Tell us what happened');
    }

    await insertRoommateReport(db, { reporterId: user.user_id, reportedId, reason, details });

    return jsonResponse({ data: { reported_id: reportedId } }, 201);
  });
}
