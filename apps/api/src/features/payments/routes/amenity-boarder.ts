import type { Hono } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { readJsonObject } from '../../../lib/validation';
import { listBoarderAmenities } from '../repositories/amenities';
import { cancelTenancyAmenity } from '../repositories/amenity-subscription-changes';
import { requestBoarderAmenity } from '../repositories/amenity-subscriptions';
import { requestBoarderAmenityUsage } from '../repositories/amenity-usage';

import { handleAmenityError, optionalIsoDate } from './amenity-helpers';
import { positiveNumber, requireBoarder, routeId, trimmed } from './shared';

export function registerBoarderAmenityRoutes(router: Hono<{ Bindings: Env }>) {
  // ------------------------------------------------------------------ boarder

  router.get('/api/boarder/payments/amenities', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const data = await listBoarderAmenities(db, user.user_id);

    if (!data) {
      return errorResponse(403, 'Confirmed tenancy required', { code: 'no_tenancy' });
    }

    return jsonResponse({ success: true, data });
  });

  router.post('/api/boarder/payments/amenities/:amenityId/request', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const amenityId = routeId(c.req.param('amenityId'));

    if (!amenityId) {
      return errorResponse(404, 'Amenity not found');
    }

    const body = await readJsonObject(c.req.raw);
    const quantity = body.quantity !== undefined ? positiveNumber(body.quantity) ?? 0 : 1;

    if (quantity <= 0) {
      return errorResponse(400, 'quantity must be positive');
    }

    try {
      const requested = await requestBoarderAmenity(db, amenityId, user.user_id, {
        quantity,
        notes: trimmed(body, 'notes') || null,
      });

      return jsonResponse({ success: true, data: requested }, 201);
    } catch (error) {
      return handleAmenityError(error);
    }
  });

  router.post('/api/boarder/payments/amenities/:amenityId/usage-request', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const amenityId = routeId(c.req.param('amenityId'));

    if (!amenityId) {
      return errorResponse(404, 'Amenity not found');
    }

    const body = await readJsonObject(c.req.raw);
    const quantity = positiveNumber(body.quantity);
    const usageDate = optionalIsoDate(body, 'usage_date');

    if (quantity === null) {
      return errorResponse(400, 'quantity must be greater than zero');
    }

    if (usageDate === null) {
      return errorResponse(400, 'usage_date must be YYYY-MM-DD');
    }

    try {
      const requested = await requestBoarderAmenityUsage(db, amenityId, user.user_id, {
        quantity,
        usage_date: usageDate ?? null,
        notes: trimmed(body, 'notes') || null,
      });

      return jsonResponse({ success: true, data: requested }, 201);
    } catch (error) {
      return handleAmenityError(error);
    }
  });

  router.post('/api/boarder/payments/amenities/subscriptions/:subscriptionId/cancel', async c => {
    const db = requireDb(c.env);
    const user = await requireBoarder(c);
    const subscriptionId = routeId(c.req.param('subscriptionId'));

    if (!subscriptionId) {
      return errorResponse(404, 'Subscription not found');
    }

    try {
      const cancelled = await cancelTenancyAmenity(db, subscriptionId, {
        role: 'boarder',
        userId: user.user_id,
      });

      return jsonResponse({ success: true, data: cancelled });
    } catch (error) {
      return handleAmenityError(error);
    }
  });
}
