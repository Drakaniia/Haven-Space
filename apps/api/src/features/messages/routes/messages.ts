import { Hono } from 'hono';

import type { Env } from '../../../env';
import { registerSendingRoutes } from './sending';
import { registerThreadActionRoutes } from './thread-actions';
import { registerThreadRoutes } from './threads';

/**
 * Landlord ↔ boarder messaging (spec `messages-feature-review` §4.2).
 *
 * Every handler resolves the caller's side of the thread and rejects anyone who
 * is not a participant, so a thread id is never enough to read or write it.
 * Errors are thrown as `HttpError`; `index.ts` turns them into the standard JSON
 * error body.
 */
const messageRoutes = new Hono<{ Bindings: Env }>();

registerThreadRoutes(messageRoutes);
registerSendingRoutes(messageRoutes);
registerThreadActionRoutes(messageRoutes);

export default messageRoutes;
