import type { Hono } from 'hono';

import type { Env } from '../../../env';
import { requireD1 } from '../../../lib/d1';
import { HttpError, jsonResponse } from '../../../lib/http';
import { readJsonObject } from '../../../lib/validation';
import { insertAdminAuditLog } from '../../admin/repositories/admin-audit-log';
import { insertMessageReport, setThreadBlock } from '../repositories/message-moderation';
import { softDeleteThreadForSide } from '../repositories/messages';
import { markThreadRead } from '../repositories/thread-messages';
import {
  MAX_REPORT_DETAILS,
  REPORT_REASONS,
  positiveInt,
  requireMessagingUser,
  requireParticipant,
} from './shared';

export function registerThreadActionRoutes(routes: Hono<{ Bindings: Env }>) {
  /** `POST /api/messages/threads/:id/read` — the only writer of read state (R8). */
  routes.post('/api/messages/threads/:id/read', async c => {
    const db = requireD1(c.env);
    const user = await requireMessagingUser(c);
    const threadId = positiveInt(c.req.param('id'));

    if (!threadId) {
      throw new HttpError(404, 'Conversation not found', { code: 'thread_not_found' });
    }

    await requireParticipant(db, threadId, user.user_id);
    await markThreadRead(db, { threadId, readerId: user.user_id });

    return jsonResponse({ message: 'Conversation marked as read' });
  });

  /** `DELETE /api/messages/threads/:id` — per-side soft delete (R11). */
  routes.delete('/api/messages/threads/:id', async c => {
    const db = requireD1(c.env);
    const user = await requireMessagingUser(c);
    const threadId = positiveInt(c.req.param('id'));

    if (!threadId) {
      throw new HttpError(404, 'Conversation not found', { code: 'thread_not_found' });
    }

    const { side } = await requireParticipant(db, threadId, user.user_id);
    await softDeleteThreadForSide(db, { threadId, side });

    return jsonResponse({ message: 'Conversation removed' });
  });

  /** `POST /api/messages/threads/:id/block` — reversible, messaging-only (D18/R6). */
  routes.post('/api/messages/threads/:id/block', async c => {
    const db = requireD1(c.env);
    const user = await requireMessagingUser(c);
    const threadId = positiveInt(c.req.param('id'));

    if (!threadId) {
      throw new HttpError(404, 'Conversation not found', { code: 'thread_not_found' });
    }

    await requireParticipant(db, threadId, user.user_id);
    const body = await readJsonObject(c.req.raw);

    if (typeof body.blocked !== 'boolean') {
      throw new HttpError(400, 'blocked must be true or false', { code: 'invalid_block' });
    }

    await setThreadBlock(db, { threadId, userId: user.user_id, blocked: body.blocked });

    return jsonResponse({ data: { blocked: body.blocked } });
  });

  /**
   * `POST /api/messages/threads/:id/report` — metadata-only report (R7/R12/D26).
   *
   * The body is never stored; the admin audit log records the report's existence so
   * triage stays possible without admins reading content.
   */
  routes.post('/api/messages/threads/:id/report', async c => {
    const db = requireD1(c.env);
    const user = await requireMessagingUser(c);
    const threadId = positiveInt(c.req.param('id'));

    if (!threadId) {
      throw new HttpError(404, 'Conversation not found', { code: 'thread_not_found' });
    }

    await requireParticipant(db, threadId, user.user_id);
    const body = await readJsonObject(c.req.raw);
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

    if (!REPORT_REASONS.includes(reason)) {
      throw new HttpError(400, `reason must be one of ${REPORT_REASONS.join(', ')}`, {
        code: 'invalid_reason',
      });
    }

    const details =
      typeof body.details === 'string' ? body.details.trim().slice(0, MAX_REPORT_DETAILS) : null;
    const created = await insertMessageReport(db, {
      threadId,
      reportedBy: user.user_id,
      reason,
      details: details || null,
    });

    if (!created) {
      return jsonResponse({ data: { reported: false, already_reported: true } });
    }

    await insertAdminAuditLog(db, user.user_id, 'message_report', [threadId], `reported:${reason}`);

    return jsonResponse({ data: { reported: true, already_reported: false } }, 201);
  });
}
