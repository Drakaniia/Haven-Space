import {
  BOARDER_CANCELLABLE,
  MAINTENANCE_CATEGORIES,
  MAINTENANCE_LOCATIONS,
  MAINTENANCE_PRIORITIES,
  type CreateMaintenanceRequestBody,
  type MaintenanceRequestDetail,
} from '@haven-space/contracts/maintenance';
import type { Hono } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { HttpError, jsonResponse } from '../../../lib/http';
import { requireBoarder, routeId } from '../../payments/routes/shared';
import {
  addComment,
  applyStatus,
  createRequest,
  findActiveTenancy,
  findActor,
  findRequestDetail,
  listRequests,
  notifyManagersOfComment,
  notifyManagersOfNew,
} from '../repositories';
import { badRequest, readForm, storePhotos, text } from './shared';

const asSet = (list: readonly string[]) => new Set(list);
const CATEGORIES = asSet(MAINTENANCE_CATEGORIES);
const LOCATIONS = asSet(MAINTENANCE_LOCATIONS);
const PRIORITIES = asSet(MAINTENANCE_PRIORITIES);

function parseCreate(form: FormData): CreateMaintenanceRequestBody {
  let raw: Record<string, unknown>;

  try {
    raw = JSON.parse(String(form.get('data') ?? ''));
  } catch {
    return badRequest('Field "data" must be valid JSON');
  }

  const title = text(raw.title, 120);
  const description = text(raw.description, 2000);
  const category = String(raw.category);
  const location = String(raw.location);
  const priority = String(raw.priority);
  const categoryOther = text(raw.category_other, 80);
  const locationDetail = text(raw.location_detail, 120);

  if (!title) badRequest('A title (max 120 characters) is required');
  if (!description) badRequest('A description (max 2000 characters) is required');
  if (!CATEGORIES.has(category)) badRequest('Invalid category');
  if (!LOCATIONS.has(location)) badRequest('Invalid location');
  if (!PRIORITIES.has(priority)) badRequest('Invalid priority');
  if (category === 'other' && !categoryOther) badRequest('Describe the category for "other"');
  if (location === 'other' && !locationDetail) badRequest('Describe the location for "other"');

  return {
    title: title!,
    description: description!,
    category: category as CreateMaintenanceRequestBody['category'],
    category_other: category === 'other' ? categoryOther : null,
    location: location as CreateMaintenanceRequestBody['location'],
    location_detail: location === 'other' ? locationDetail : null,
    priority: priority as CreateMaintenanceRequestBody['priority'],
  };
}

function ref(detail: MaintenanceRequestDetail) {
  return {
    id: detail.id,
    reference: detail.reference,
    title: detail.title,
    propertyId: detail.property_id,
  };
}

export function registerBoarderMaintenanceRoutes(router: Hono<{ Bindings: Env }>) {
  const viewerOf = async (c: Parameters<typeof requireBoarder>[0]) => ({
    role: 'boarder' as const,
    userId: (await requireBoarder(c)).user_id,
  });

  const load = async (c: Parameters<typeof requireBoarder>[0]) => {
    const viewer = await viewerOf(c);
    const detail = await findRequestDetail(
      requireDb(c.env),
      viewer,
      routeId(c.req.param('id')) ?? 0
    );

    if (!detail) throw new HttpError(404, 'Maintenance request not found');

    return { viewer, detail };
  };

  router.get('/api/boarder/maintenance', async c => {
    const viewer = await viewerOf(c);

    return jsonResponse({ success: true, data: await listRequests(requireDb(c.env), viewer) });
  });

  router.post('/api/boarder/maintenance', async c => {
    const viewer = await viewerOf(c);
    const db = requireDb(c.env);
    const form = await readForm(c);
    const body = parseCreate(form);
    const tenancy = await findActiveTenancy(db, viewer.userId);

    if (!tenancy) {
      throw new HttpError(403, 'An active tenancy is required to report a problem', {
        code: 'no_active_tenancy',
      });
    }

    const photos = await storePhotos(c, form, viewer.userId);
    const boarder = await findActor(db, viewer.userId, 'boarder');
    const id = await createRequest(
      db,
      {
        boarder,
        tenancyId: tenancy.id,
        propertyId: tenancy.property_id,
        roomId: body.location === 'my_room' ? tenancy.room_id : null,
        title: body.title,
        category: body.category,
        categoryOther: body.category_other ?? null,
        location: body.location,
        locationDetail: body.location_detail ?? null,
        description: body.description,
        priority: body.priority,
      },
      photos
    );
    const detail = (await findRequestDetail(db, viewer, id))!;

    await notifyManagersOfNew(db, ref(detail), viewer.userId, boarder.name, body.priority);

    return jsonResponse({ success: true, data: detail }, 201);
  });

  router.get('/api/boarder/maintenance/:id', async c => {
    const { detail } = await load(c);

    return jsonResponse({ success: true, data: detail });
  });

  router.post('/api/boarder/maintenance/:id/cancel', async c => {
    const { viewer, detail } = await load(c);
    const db = requireDb(c.env);

    if (!BOARDER_CANCELLABLE.includes(detail.status)) {
      throw new HttpError(409, `A ${detail.status} request can no longer be cancelled`, {
        code: 'maintenance_not_cancellable',
      });
    }

    await applyStatus(
      db,
      detail.id,
      await findActor(db, viewer.userId, 'boarder'),
      detail.status,
      'cancelled',
      null
    );

    return jsonResponse({ success: true, data: await findRequestDetail(db, viewer, detail.id) });
  });

  // Comments are open on every request except cancelled ones (resolved/rejected can still be discussed).
  router.post('/api/boarder/maintenance/:id/comments', async c => {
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
    const author = await findActor(db, viewer.userId, 'boarder');

    await addComment(db, detail.id, author, body!, photos);
    await notifyManagersOfComment(db, ref(detail), viewer.userId, author.name);

    return jsonResponse(
      { success: true, data: await findRequestDetail(db, viewer, detail.id) },
      201
    );
  });
}
