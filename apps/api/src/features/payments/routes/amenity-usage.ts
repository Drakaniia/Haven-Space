import type { Hono } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { readJsonObject } from '../../../lib/validation';
import { logAmenityUsage, reviewAmenityUsage } from '../repositories/amenity-usage';

import { handleAmenityError, optionalIsoDate } from './amenity-helpers';
import { landlordUser, routeId, trimmed } from './shared';

export function registerAmenityUsageRoutes(router: Hono<{ Bindings: Env }>) {
  router.post('/api/landlord/properties/:propertyId/amenities/:amenityId/usage', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const propertyId = routeId(c.req.param('propertyId'));
    const amenityId = routeId(c.req.param('amenityId'));

    if (!propertyId || !amenityId) {
      return errorResponse(404, 'Amenity not found');
    }

    const body = await readJsonObject(c.req.raw);
    const appIds = Array.isArray(body.application_ids)
      ? body.application_ids
          .map(value => routeId(String(value)))
          .filter((value): value is number => value !== null)
      : body.application_id !== undefined
      ? [routeId(String(body.application_id))].filter((value): value is number => value !== null)
      : [];

    if (appIds.length === 0) {
      return errorResponse(400, 'Choose at least one active tenancy');
    }

    const dueDate = optionalIsoDate(body, 'due_date');
    const usageDate = optionalIsoDate(body, 'usage_date');

    if (dueDate === null || usageDate === null) {
      return errorResponse(400, 'Dates must be YYYY-MM-DD');
    }

    try {
      const logs = await logAmenityUsage(db, propertyId, amenityId, user.user_id, {
        application_ids: appIds,
        quantity: body.quantity !== undefined ? Number(body.quantity) : null,
        previous_reading:
          body.previous_reading !== undefined &&
          body.previous_reading !== null &&
          body.previous_reading !== ''
            ? Number(body.previous_reading)
            : null,
        current_reading:
          body.current_reading !== undefined &&
          body.current_reading !== null &&
          body.current_reading !== ''
            ? Number(body.current_reading)
            : null,
        due_date: dueDate ?? null,
        usage_date: usageDate ?? null,
        notes: trimmed(body, 'notes') || null,
      });

      return jsonResponse({ success: true, data: logs }, 201);
    } catch (error) {
      return handleAmenityError(error);
    }
  });

  router.post('/api/landlord/payments/amenities/usage/:logId/approve', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const logId = routeId(c.req.param('logId'));

    if (!logId) {
      return errorResponse(404, 'Usage request not found');
    }

    const body = await readJsonObject(c.req.raw);
    const dueDate = optionalIsoDate(body, 'due_date');

    if (dueDate === null) {
      return errorResponse(400, 'due_date must be YYYY-MM-DD');
    }

    try {
      const posted = await reviewAmenityUsage(db, logId, user.user_id, 'approve', {
        due_date: dueDate ?? null,
      });

      return jsonResponse({ success: true, data: posted });
    } catch (error) {
      return handleAmenityError(error);
    }
  });

  router.post('/api/landlord/payments/amenities/usage/:logId/reject', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const logId = routeId(c.req.param('logId'));

    if (!logId) {
      return errorResponse(404, 'Usage request not found');
    }

    const body = await readJsonObject(c.req.raw);

    try {
      const rejected = await reviewAmenityUsage(db, logId, user.user_id, 'reject', {
        reason: trimmed(body, 'reason') || null,
      });

      return jsonResponse({ success: true, data: rejected });
    } catch (error) {
      return handleAmenityError(error);
    }
  });
}
