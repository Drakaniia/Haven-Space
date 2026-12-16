import type { Context } from 'hono';

import type { Env } from '../../../env';
import { requireDb } from '../../../lib/db';
import { errorResponse, jsonResponse } from '../../../lib/http';
import { getPublicListingDetail, listPublicListings } from '../repositories/listings';
import { listSimilarPublicListings } from '../repositories/similar-listings';
import {
  formatListingDetail,
  formatPopularLocation,
  formatPublicProperty,
  formatSimilarProperty,
  parseLimit,
  publicListingFilters,
} from './shared';

const BUKIDNON_POPULAR_LOCATIONS = [
  { city: 'Malaybalay City', province: 'Bukidnon', property_count: 0 },
  { city: 'Valencia City', province: 'Bukidnon', property_count: 0 },
  { city: 'Maramag', province: 'Bukidnon', property_count: 0 },
  { city: 'Manolo Fortich', province: 'Bukidnon', property_count: 0 },
  { city: 'Don Carlos', province: 'Bukidnon', property_count: 0 },
];

export async function handlePublicRooms(c: Context<{ Bindings: Env }>) {
  const filters = publicListingFilters(new URL(c.req.url));
  const result = await listPublicListings(requireDb(c.env), filters);

  return jsonResponse({
    data: {
      properties: result.properties.map(property =>
        formatPublicProperty(
          property,
          result.amenities.get(Number(property.id)) ?? [],
          result.propertyPhotos.get(Number(property.id)) ?? [],
          result.rooms.get(Number(property.id)) ?? [],
          result.roomPhotos
        )
      ),
      total_count: result.totalCount,
      limit: filters.limit,
      offset: filters.offset,
    },
  });
}

export async function handleRoomDetail(c: Context<{ Bindings: Env }>) {
  const propertyId = Number.parseInt(c.req.query('id') ?? '', 10);

  if (!Number.isFinite(propertyId)) {
    return errorResponse(400, 'Property ID is required');
  }

  const detail = await getPublicListingDetail(requireDb(c.env), propertyId);

  if (!detail) {
    return errorResponse(404, 'Property not found');
  }

  return jsonResponse({
    data: formatListingDetail(
      detail.property,
      detail.amenities,
      detail.propertyPhotos,
      detail.rooms,
      detail.roomPhotos,
      detail.landlordProperties
    ),
  });
}

export async function handleSimilarRooms(c: Context<{ Bindings: Env }>) {
  const propertyId = Number.parseInt(c.req.query('id') ?? '', 10);

  if (!Number.isFinite(propertyId)) {
    return errorResponse(400, 'Property ID is required');
  }

  const limit = Math.max(parseLimit(c.req.query('limit') ?? null, 3, 10), 1);
  const properties = await listSimilarPublicListings(requireDb(c.env), propertyId, limit);

  if (!properties) {
    return errorResponse(404, 'Property not found');
  }

  return jsonResponse({
    data: properties.map(formatSimilarProperty),
  });
}

export async function handlePopularLocations(c: Context<{ Bindings: Env }>) {
  const limit = parseLimit(c.req.query('limit') ?? null, 6, 20);

  return jsonResponse({
    data: {
      locations: BUKIDNON_POPULAR_LOCATIONS.map(formatPopularLocation).slice(0, limit),
    },
  });
}
