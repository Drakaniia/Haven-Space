import type { Context } from 'hono';

import type { Env } from '../../../../env';
import { requireDb } from '../../../../lib/db';
import { errorResponse, jsonResponse } from '../../../../lib/http';
import { readJsonObject } from '../../../../lib/validation';
import {
  findLandlordPropertyForUpdate,
  resetListingModerationForReview,
  setPropertyPublication,
} from '../../repositories/landlord-properties';
import { parsePositiveInt, requireLandlord } from '../shared';

/**
 * Body `{ status: 'available' | 'hidden' }` → `'available' | 'hidden' | null`.
 * Shared with the admin route so both accept the same vocabulary.
 */
export function publicationStatusFromBody(
  body: Record<string, unknown>
): 'available' | 'hidden' | null {
  return body.status === 'available' || body.status === 'hidden' ? body.status : null;
}

export const PUBLICATION_NOT_ALLOWED =
  'Only published or unpublished listings can be toggled, and publishing needs at least one room';

/**
 * Publish / unpublish a listing (issue #99). Owner and co-managers only; the
 * change never touches rooms, boarders, applications or billing.
 */
export async function handleSetListingPublication(c: Context<{ Bindings: Env }>) {
  const db = requireDb(c.env);
  const user = await requireLandlord(c);

  if (user instanceof Response) {
    return user;
  }

  const propertyId = parsePositiveInt(c.req.param('id'));
  const status = publicationStatusFromBody(await readJsonObject(c.req.raw));

  if (!propertyId || !status) {
    return errorResponse(400, "Property ID and status ('available' or 'hidden') are required");
  }

  const property = await findLandlordPropertyForUpdate(db, propertyId, user.user_id);

  if (!property) {
    return errorResponse(403, 'Property not found or access denied');
  }

  const changes = await setPropertyPublication(db, {
    propertyId,
    status,
    landlordId: user.user_id,
  });

  if (changes === 0) {
    return errorResponse(409, PUBLICATION_NOT_ALLOWED);
  }

  // Same rule as the edit form (D11/R8): publishing a rejected listing asks for review.
  if (status === 'available' && property.listing_moderation_status === 'rejected') {
    await resetListingModerationForReview(db, { propertyId, landlordId: user.user_id });
  }

  return jsonResponse({
    message: status === 'available' ? 'Property published' : 'Property unpublished',
    data: { id: propertyId, status },
  });
}
