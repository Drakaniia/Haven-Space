import { Hono, type Context } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { readJsonObject, type JsonRecord } from '../../../lib/validation';
import type { AmenityBillingModel } from '@haven-space/contracts/payments';
import {
  createPaidAmenities,
  deletePaidAmenity,
  listLandlordPropertyAmenities,
  updatePaidAmenity,
} from '../repositories/amenities';
import type { CreatePaidAmenityInput } from '../repositories/amenity-types';

import { registerBoarderAmenityRoutes } from './amenity-boarder';
import { registerAmenitySubscriptionRoutes } from './amenity-subscriptions';
import { registerAmenityUsageRoutes } from './amenity-usage';
import { landlordUser, nonNegativeNumber, positiveNumber, routeId, trimmed } from './shared';

const BILLING_MODELS = new Set<AmenityBillingModel>(['monthly', 'per_use', 'one_time']);

function parseAmenityItem(record: JsonRecord): CreatePaidAmenityInput | string {
  const name = trimmed(record, 'name');
  const billingModel = trimmed(record, 'billing_model') as AmenityBillingModel;
  const isIncluded = Boolean(record.is_included);
  const price = isIncluded ? 0 : nonNegativeNumber(record.price);

  if (!name) {
    return 'Amenity name is required';
  }

  if (!BILLING_MODELS.has(billingModel)) {
    return 'billing_model must be monthly, per_use, or one_time';
  }

  if (price === null) {
    return 'price must be zero or positive';
  }

  let maxSlots: number | null = null;

  if (record.max_slots !== undefined && record.max_slots !== null && record.max_slots !== '') {
    const parsedSlots = positiveNumber(record.max_slots);

    if (parsedSlots === null) {
      return 'max_slots must be a positive integer';
    }

    maxSlots = Math.round(parsedSlots);
  }

  return {
    name,
    description: trimmed(record, 'description') || null,
    icon: trimmed(record, 'icon') || 'sparkles',
    billing_model: billingModel,
    price,
    unit_label: trimmed(record, 'unit_label') || 'unit',
    is_metered: Boolean(record.is_metered),
    is_included: isIncluded,
    max_slots: maxSlots,
    allow_boarder_request:
      record.allow_boarder_request !== undefined ? Boolean(record.allow_boarder_request) : true,
  };
}

export function registerAmenityRoutes(router: Hono<{ Bindings: Env }>) {
  router.get('/api/landlord/payments/amenities', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const propertyId = routeId(c.req.query('propertyId'));

    if (!propertyId) {
      return errorResponse(400, 'propertyId is required');
    }

    const data = await listLandlordPropertyAmenities(db, propertyId, user.user_id);

    if (!data) {
      return errorResponse(404, 'Property not found');
    }

    return jsonResponse({ success: true, data });
  });

  router.post('/api/landlord/properties/:propertyId/amenities', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const propertyId = routeId(c.req.param('propertyId'));

    if (!propertyId) {
      return errorResponse(404, 'Property not found');
    }

    const body = await readJsonObject(c.req.raw);
    const rawItems = Array.isArray(body.items) ? (body.items as JsonRecord[]) : [body];

    if (rawItems.length === 0) {
      return errorResponse(400, 'Provide at least one amenity item');
    }

    const parsed: CreatePaidAmenityInput[] = [];

    for (const item of rawItems) {
      const result = parseAmenityItem(item);

      if (typeof result === 'string') {
        return errorResponse(400, result);
      }

      parsed.push(result);
    }

    const created = await createPaidAmenities(db, propertyId, user.user_id, parsed);

    if (!created) {
      return errorResponse(404, 'Property not found');
    }

    return jsonResponse({ success: true, data: created }, 201);
  });

  router.patch('/api/landlord/payments/amenities/:amenityId', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const amenityId = routeId(c.req.param('amenityId'));

    if (!amenityId) {
      return errorResponse(404, 'Amenity not found');
    }

    const body = await readJsonObject(c.req.raw);
    const patch: Partial<CreatePaidAmenityInput> & { is_active?: boolean } = {};

    if (body.name !== undefined) {
      const name = trimmed(body, 'name');

      if (!name) return errorResponse(400, 'Amenity name cannot be empty');
      patch.name = name;
    }

    if (body.description !== undefined) {
      patch.description = trimmed(body, 'description') || null;
    }

    if (body.icon !== undefined) {
      patch.icon = trimmed(body, 'icon') || 'sparkles';
    }

    if (body.billing_model !== undefined) {
      const model = trimmed(body, 'billing_model') as AmenityBillingModel;

      if (!BILLING_MODELS.has(model)) {
        return errorResponse(400, 'billing_model must be monthly, per_use, or one_time');
      }

      patch.billing_model = model;
    }

    if (body.price !== undefined) {
      const price = nonNegativeNumber(body.price);

      if (price === null) return errorResponse(400, 'price must be zero or positive');
      patch.price = price;
    }

    if (body.unit_label !== undefined) {
      patch.unit_label = trimmed(body, 'unit_label') || 'unit';
    }

    if (body.is_metered !== undefined) patch.is_metered = Boolean(body.is_metered);
    if (body.is_included !== undefined) patch.is_included = Boolean(body.is_included);
    if (body.allow_boarder_request !== undefined) {
      patch.allow_boarder_request = Boolean(body.allow_boarder_request);
    }

    if (body.is_active !== undefined) patch.is_active = Boolean(body.is_active);

    if (body.max_slots !== undefined) {
      if (body.max_slots === null || body.max_slots === '') {
        patch.max_slots = null;
      } else {
        const slots = positiveNumber(body.max_slots);

        if (slots === null) return errorResponse(400, 'max_slots must be a positive integer');
        patch.max_slots = Math.round(slots);
      }
    }

    const updated = await updatePaidAmenity(db, amenityId, user.user_id, patch);

    if (!updated) {
      return errorResponse(404, 'Amenity not found');
    }

    return jsonResponse({ success: true, data: updated });
  });

  router.delete('/api/landlord/payments/amenities/:amenityId', async c => {
    const db = requireDb(c.env);
    const user = await landlordUser(c);

    if (user instanceof Response) {
      return user;
    }

    const amenityId = routeId(c.req.param('amenityId'));
    const result = amenityId ? await deletePaidAmenity(db, amenityId, user.user_id) : null;

    if (!result) {
      return errorResponse(404, 'Amenity not found');
    }

    if (result === 'in_use') {
      return errorResponse(
        409,
        'This amenity has subscriptions, usage or charges. Archive it instead.'
      );
    }

    return jsonResponse({ success: true, data: { id: amenityId } });
  });

  registerAmenitySubscriptionRoutes(router);
  registerAmenityUsageRoutes(router);
  registerBoarderAmenityRoutes(router);
}
