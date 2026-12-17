import {
  MAINTENANCE_CATEGORIES,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_STATUSES,
  MAINTENANCE_TRANSITIONS,
  type MaintenanceListQuery,
  type MaintenanceStatus,
} from '@haven-space/contracts/maintenance';
import type { Context, Hono } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { HttpError, jsonResponse } from '../../../lib/http';
import { readJsonObject } from '../../../lib/validation';
import { requireLandlord } from '../../landlord/routes/shared';
import { routeId } from '../../payments/routes/shared';
import {
  addComment,
  applyStatus,
  countRequests,
  findActor,
  findRequestDetail,
  listRequests,
  notifyBoarderOfComment,
  notifyBoarderOfStatus,
} from '../repositories';
import { badRequest, readForm, storePhotos, text } from './shared';

type Ctx = Context<{ Bindings: Env }>;

function parseQuery(c: Ctx): MaintenanceListQuery {
  const q = c.req.query();
  const id = (v?: string) => (v ? routeId(v) ?? badRequest('Invalid id filter') : undefined);
  const oneOf = <T extends string>(v: string | undefined, list: readonly T[], label: string) =>
    v === undefined || v === ''
      ? undefined
      : (list as readonly string[]).includes(v)
      ? (v as T)
      : badRequest(`Invalid ${label}`);
  const date = (v?: string) =>
    v ? (Number.isNaN(Date.parse(v)) ? badRequest('Invalid date filter') : v) : undefined;

  return {
    status: oneOf(q.status, MAINTENANCE_STATUSES, 'status'),
    category: oneOf(q.category, MAINTENANCE_CATEGORIES, 'category'),
    priority: oneOf(q.priority, MAINTENANCE_PRIORITIES, 'priority'),
    property_id: id(q.property_id),
    room_id: id(q.room_id),
    from: date(q.from),
    to: date(q.to),
    q: q.q?.trim() || undefined,
  };
}

export function registerLandlordMaintenanceRoutes(router: Hono<{ Bindings: Env }>) {
  const viewerOf = async (c: Ctx) => {
    const user = await requireLandlord(c);

    if (user instanceof Response) {
      throw new HttpError(403, 'Forbidden: You do not have permission to access this resource');
    }

    return { role: 'landlord' as const, userId: user.user_id };
  };

  const load = async (c: Ctx) => {
    const viewer = await viewerOf(c);
    const detail = await findRequestDetail(
      requireDb(c.env),
      viewer,
      routeId(c.req.param('id')) ?? 0
    );

    if (!detail) throw new HttpError(404, 'Maintenance request not found');

    return { viewer, detail };
  };

  router.get('/api/landlord/maintenance', async c => {
    const viewer = await viewerOf(c);
    const db = requireDb(c.env);
    const query = parseQuery(c);

    return jsonResponse({
      success: true,
      data: await listRequests(db, viewer, query),
      counts: await countRequests(db, viewer, query.property_id),
    });
  });

  router.get('/api/landlord/maintenance/:id', async c => {
    const { detail } = await load(c);

    return jsonResponse({ success: true, data: detail });
  });

  router.patch('/api/landlord/maintenance/:id/status', async c => {
    const { viewer, detail } = await load(c);
    const db = requireDb(c.env);
    const body = await readJsonObject(c.req.raw);
    const to = String(body.status) as MaintenanceStatus;
    const note = text(body.note, 2000);

    if (!MAINTENANCE_STATUSES.includes(to) || to === 'submitted' || to === 'cancelled') {
      badRequest('Invalid status');
    }

    if (!MAINTENANCE_TRANSITIONS[detail.status].includes(to)) {
      throw new HttpError(409, `Cannot move a ${detail.status} request to ${to}`, {
        code: 'maintenance_invalid_transition',
      });
    }

    if (to === 'rejected' && !note) badRequest('A reason is required to reject a request');

    await applyStatus(
      db,
      detail.id,
      await findActor(db, viewer.userId, 'landlord'),
      detail.status,
      to,
      note
    );
    await notifyBoarderOfStatus(
      db,
      {
        id: detail.id,
        reference: detail.reference,
        title: detail.title,
        propertyId: detail.property_id,
      },
      detail.boarder_id,
      to,
      note
    );

    return jsonResponse({ success: true, data: await findRequestDetail(db, viewer, detail.id) });
  });

  router.post('/api/landlord/maintenance/:id/comments', async c => {
    const { viewer, detail } = await load(c);
    const db = requireDb(c.env);

    if (detail.status === 'cancelled') {
      throw new HttpError(409, 'A cancelled request cannot be commented on', {
        code: 'maintenance_closed',
      });
    }

    const form = await readForm(c);
    const body = text(form.get('body'), 2000);

    if (!body) badRequest('A comment (max 2000 characters) is required');

    const photos = await storePhotos(c, form, viewer.userId);
    const author = await findActor(db, viewer.userId, 'landlord');

    await addComment(db, detail.id, author, body!, photos);
    await notifyBoarderOfComment(
      db,
      {
        id: detail.id,
        reference: detail.reference,
        title: detail.title,
        propertyId: detail.property_id,
      },
      detail.boarder_id,
      author.name
    );

    return jsonResponse(
      { success: true, data: await findRequestDetail(db, viewer, detail.id) },
      201
    );
  });
}
