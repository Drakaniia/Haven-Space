import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';

import { addresses, landlordProfiles, properties, rooms, users, type Database } from '../../../db';
import { listAmenities, listPropertyPhotos, type PropertyPhotoRow } from './listing-relations';

export interface MapPropertyRow {
  id: number;
  name: string;
  description: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  price: number;
  status: string;
  listing_moderation_status: string;
  created_at: string | null;
  landlord_id: number;
  city: string | null;
  province: string | null;
  rooms_count: number;
  occupied_rooms: number;
  landlord_first_name: string | null;
  landlord_last_name: string | null;
  landlord_business_name: string | null;
}

export interface MapPropertiesResult {
  properties: MapPropertyRow[];
  amenities: Map<number, string[]>;
  propertyPhotos: Map<number, PropertyPhotoRow[]>;
}

export async function listAllMapProperties(db: Database): Promise<MapPropertiesResult> {
  const propertyRows = await db
    .select({
      id: properties.id,
      name: properties.title,
      description: properties.description,
      address: addresses.address_line_1,
      latitude: addresses.latitude,
      longitude: addresses.longitude,
      price: properties.price,
      status: properties.status,
      listing_moderation_status: properties.listing_moderation_status,
      created_at: properties.created_at,
      landlord_id: properties.landlord_id,
      city: addresses.city,
      province: addresses.province,
      rooms_count: sql<number>`COUNT(DISTINCT ${rooms.id})::int`,
      occupied_rooms: sql<number>`COALESCE(SUM(CASE WHEN ${rooms.status} = 'occupied' THEN 1 ELSE 0 END), 0)::int`,
      landlord_first_name: users.first_name,
      landlord_last_name: users.last_name,
      landlord_business_name: landlordProfiles.boarding_house_name,
    })
    .from(properties)
    .leftJoin(addresses, eq(properties.address_id, addresses.id))
    .leftJoin(rooms, and(eq(properties.id, rooms.property_id), isNull(rooms.deleted_at)))
    .leftJoin(users, eq(users.id, properties.landlord_id))
    .leftJoin(landlordProfiles, eq(landlordProfiles.user_id, properties.landlord_id))
    .where(
      and(
        isNull(properties.deleted_at),
        inArray(properties.status, ['available', 'active']),
        eq(properties.listing_moderation_status, 'published'),
        isNotNull(addresses.latitude),
        isNotNull(addresses.longitude)
      )
    )
    .groupBy(
      properties.id,
      properties.title,
      properties.description,
      addresses.address_line_1,
      addresses.latitude,
      addresses.longitude,
      properties.price,
      properties.status,
      properties.listing_moderation_status,
      properties.created_at,
      properties.landlord_id,
      addresses.city,
      addresses.province,
      users.first_name,
      users.last_name,
      landlordProfiles.boarding_house_name
    )
    .orderBy(desc(properties.created_at));

  const propertyIds = propertyRows.map(property => Number(property.id));
  const [amenitiesMap, propertyPhotosMap] = await Promise.all([
    listAmenities(db, propertyIds),
    listPropertyPhotos(db, propertyIds),
  ]);

  return {
    properties: propertyRows,
    amenities: amenitiesMap,
    propertyPhotos: propertyPhotosMap,
  };
}
