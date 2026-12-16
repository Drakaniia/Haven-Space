import type { Hono } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { readJsonObject } from '../../../lib/validation';
import {
  cancelTenancyAmenity,
  rejectTenancyAmenity,
  updateTenancyAmenity,
} from '../repositories/amenity-subscription-changes';
import { approveTenancyAmenity, assignTenancyAmenity } from '../repositories/amenity-subscriptions';

import { handleAmenityError, optionalIsoDate } from './amenity-helpers';
import { landlordUser, nonNegativeNumber, positiveNumber, routeId, trimmed } from './shared';

export function registerAmenitySubscriptionRoutes(router: Hono<{ Bindings: Env }>) {
  router.post('/api/landlord/properties/:propertyId/amenities/:amenityId/assign', async c => {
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
    const applicationId = routeId(String(body.application_id ?? ''));
    const dueDate = optionalIsoDate(body, 'due_date');

    if (!applicationId) {
      return errorResponse(400, 'application_id is required');
    }

    if (dueDate === null) {
      return errorResponse(400, 'due_date must be YYYY-MM-DD');
    }

    const quantity = body.quantity !== undefined ? positiveNumber(body.quantity) ?? 0 : 1;

    if (quantity <= 0) {
      return errorResponse(400, 'quantity must be positive');
    }

    try {
      const assigned = await assignTenancyAmenity(db, propertyId, amenityId, user.user_id, {
        application_id: applicationId,
        quantity,
        due_date: dueDate ?? null,
        notes: trimmed(body, 'notes') || null,
      });

      return jsonResponse({ success: true, data: assigned }, 201);
    } catch (error) {
      return handleAmenityError(error);
    }
  });

  router.post('/api/landlord/payments/amenities/requests/:subscriptionId/approve', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const subscriptionId = routeId(c.req.param('subscriptionId'));

    if (!subscriptionId) {
      return errorResponse(404, 'Request not found');
    }

    const body = await readJsonObject(c.req.raw);
    const dueDate = optionalIsoDate(body, 'due_date');

    if (dueDate === null) {
      return errorResponse(400, 'due_date must be YYYY-MM-DD');
    }

    try {
      const approved = await approveTenancyAmenity(db, subscriptionId, user.user_id, dueDate);

      return jsonResponse({ success: true, data: approved });
    } catch (error) {
      return handleAmenityError(error);
    }
  });

  router.post('/api/landlord/payments/amenities/requests/:subscriptionId/reject', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const subscriptionId = routeId(c.req.param('subscriptionId'));

    if (!subscriptionId) {
      return errorResponse(404, 'Request not found');
    }

    const body = await readJsonObject(c.req.raw);

    try {
      const rejected = await rejectTenancyAmenity(
        db,
        subscriptionId,
        user.user_id,
        trimmed(body, 'reason') || null
      );

      return jsonResponse({ success: true, data: rejected });
    } catch (error) {
      return handleAmenityError(error);
    }
  });

  router.patch('/api/landlord/payments/amenities/subscriptions/:subscriptionId', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const subscriptionId = routeId(c.req.param('subscriptionId'));

    if (!subscriptionId) {
      return errorResponse(404, 'Subscription not found');
    }

    const body = await readJsonObject(c.req.raw);
    const patch: { unit_price_snapshot?: number; quantity?: number } = {};

    if (body.unit_price_snapshot !== undefined) {
      const price = nonNegativeNumber(body.unit_price_snapshot);

      if (price === null) return errorResponse(400, 'unit_price_snapshot must be zero or positive');
      patch.unit_price_snapshot = price;
    }

    if (body.quantity !== undefined) {
      const qty = positiveNumber(body.quantity);

      if (qty === null) return errorResponse(400, 'quantity must be positive');
      patch.quantity = qty;
    }

    try {
      const updated = await updateTenancyAmenity(db, subscriptionId, user.user_id, patch);

      return jsonResponse({ success: true, data: updated });
    } catch (error) {
      return handleAmenityError(error);
    }
  });

  router.post('/api/landlord/payments/amenities/subscriptions/:subscriptionId/cancel', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const subscriptionId = routeId(c.req.param('subscriptionId'));

    if (!subscriptionId) {
      return errorResponse(404, 'Subscription not found');
    }

    try {
      const cancelled = await cancelTenancyAmenity(db, subscriptionId, {
        role: 'landlord',
        userId: user.user_id,
      });

      return jsonResponse({ success: true, data: cancelled });
    } catch (error) {
      return handleAmenityError(error);
    }
  });
}
