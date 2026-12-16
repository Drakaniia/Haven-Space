import { and, desc, eq, isNull, sql } from 'drizzle-orm';

import {
  addresses,
  landlordProfiles,
  properties,
  rooms,
  users,
  type Database,
} from '../../../../db';
import {
  accessiblePropertyCondition,
  listAuthorizedLandlords,
} from '../../../property-access/repositories/index.js';
import type {
  LandlordPropertyListRow,
  LandlordPropertyDetailRow,
  LandlordPropertyIdentityRow,
  LandlordPropertyAccessIdentityRow,
  LandlordPropertyUpdateRow,
  LandlordAddressRow,
  LandlordPropertiesResult,
  LandlordPropertyDetailResult,
} from './properties-types.js';
import { listLandlordAmenities, listLandlordPhotos } from './properties-photos.js';

export async function listLandlordProperties(
  db: Database,
  landlordId: number
): Promise<LandlordPropertiesResult> {
  const rows = await db
    .select({
      id: properties.id,
      title: properties.title,
      description: properties.description,
      address: addresses.address_line_1,
      city: addresses.city,
      province: addresses.province,
      latitude: addresses.latitude,
      longitude: addresses.longitude,
      price: properties.price,
      status: properties.status,
      listing_moderation_status: properties.listing_moderation_status,
      role: sql<
        'owner' | 'shared'
      >`CASE WHEN ${properties.landlord_id} = ${landlordId} THEN 'owner' ELSE 'shared' END`,
      created_at: properties.created_at,
      rooms_count: sql<number>`COUNT(DISTINCT ${rooms.id})::int`,
      occupied_rooms: sql<number>`COALESCE(SUM(CASE WHEN ${rooms.status} = 'occupied' THEN 1 ELSE 0 END), 0)::int`,
      monthly_revenue: sql<number>`COALESCE(SUM(CASE WHEN ${rooms.status} = 'occupied' THEN ${rooms.price} ELSE 0 END), 0)`,
      property_type: landlordProfiles.property_type,
      pending_applications: sql<number>`(
        SELECT COUNT(*)::int
        FROM applications app
        JOIN rooms rm ON app.room_id = rm.id
        WHERE rm.property_id = ${properties.id}
          AND app.status = 'pending'
          AND app.deleted_at IS NULL
          AND rm.deleted_at IS NULL
      )`,
      shared_landlord_count: sql<number>`(
        SELECT COUNT(*)::int
        FROM property_access pa2
        WHERE pa2.property_id = ${properties.id}
          AND pa2.removed_at IS NULL
      )`,
    })
    .from(properties)
    .leftJoin(addresses, eq(properties.address_id, addresses.id))
    .leftJoin(rooms, and(eq(properties.id, rooms.property_id), isNull(rooms.deleted_at)))
    .leftJoin(landlordProfiles, eq(landlordProfiles.user_id, properties.landlord_id))
    .where(and(accessiblePropertyCondition(landlordId), isNull(properties.deleted_at)))
    .groupBy(
      properties.id,
      properties.title,
      properties.description,
      addresses.address_line_1,
      addresses.city,
      addresses.province,
      addresses.latitude,
      addresses.longitude,
      properties.price,
      properties.status,
      properties.listing_moderation_status,
      properties.landlord_id,
      properties.created_at,
      landlordProfiles.property_type
    )
    .orderBy(desc(properties.created_at));

  const propertyRows: LandlordPropertyListRow[] = rows;
  const propertyIds = propertyRows.map(property => Number(property.id));
  const [amenities, photos] = await Promise.all([
    listLandlordAmenities(db, propertyIds),
    listLandlordPhotos(db, propertyIds),
  ]);

  return {
    properties: propertyRows,
    amenities,
    photos,
  };
}

export async function findLandlordPropertyForUpdate(
  db: Database,
  propertyId: number,
  landlordId: number
): Promise<LandlordPropertyUpdateRow | null> {
  const [row] = await db
    .select({
      id: properties.id,
      address_id: properties.address_id,
      title: properties.title,
      description: properties.description,
      price: properties.price,
      deposit: properties.deposit,
      advance: properties.advance,
      min_stay: properties.min_stay,
      property_rules: properties.property_rules,
      property_type: properties.property_type,
      gender_preference: properties.gender_preference,
      listing_moderation_status: properties.listing_moderation_status,
    })
    .from(properties)
    .where(
      and(
        eq(properties.id, propertyId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  return row ?? null;
}

export async function getLandlordAddress(
  db: Database,
  addressId: number
): Promise<LandlordAddressRow | null> {
  const [row] = await db
    .select({
      address_line_1: addresses.address_line_1,
      city: addresses.city,
      province: addresses.province,
      latitude: addresses.latitude,
      longitude: addresses.longitude,
    })
    .from(addresses)
    .where(eq(addresses.id, addressId))
    .limit(1);

  return row ?? null;
}

export async function findLandlordPropertyAccessIdentity(
  db: Database,
  propertyId: number,
  landlordId: number
): Promise<LandlordPropertyAccessIdentityRow | null> {
  const [row] = await db
    .select({
      id: properties.id,
      title: properties.title,
      role: sql<
        'owner' | 'shared'
      >`CASE WHEN ${properties.landlord_id} = ${landlordId} THEN 'owner' ELSE 'shared' END`,
    })
    .from(properties)
    .where(
      and(
        eq(properties.id, propertyId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  return row ?? null;
}

export async function findAccessibleLandlordPropertyIdentity(
  db: Database,
  propertyId: number,
  landlordId: number
): Promise<LandlordPropertyIdentityRow | null> {
  // Access-aware: used for property edits/photos that shared landlords may do.
  const [row] = await db
    .select({
      id: properties.id,
      title: properties.title,
    })
    .from(properties)
    .where(
      and(
        eq(properties.id, propertyId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(landlordId)
      )
    )
    .limit(1);

  return row ?? null;
}

export async function getLandlordPropertyDetail(
  db: Database,
  propertyId: number,
  landlordId: number
): Promise<LandlordPropertyDetailResult | null> {
  const [property] = await db
    .select({
      id: properties.id,
      title: properties.title,
      description: properties.description,
      property_type: properties.property_type,
      gender_preference: properties.gender_preference,
      address: addresses.address_line_1,
      latitude: addresses.latitude,
      longitude: addresses.longitude,
      city: addresses.city,
      province: addresses.province,
      price: properties.price,
      deposit: properties.deposit,
      advance: properties.advance,
      min_stay: properties.min_stay,
      property_rules: properties.property_rules,
      status: properties.status,
      listing_moderation_status: properties.listing_moderation_status,
      role: sql<
        'owner' | 'shared'
      >`CASE WHEN ${properties.landlord_id} = ${landlordId} THEN 'owner' ELSE 'shared' END`,
      landlord_id: properties.landlord_id,
      owner_first_name: users.first_name,
      owner_last_name: users.last_name,
      owner_email: users.email,
      created_at: properties.created_at,
      rooms_count: sql<number>`COUNT(DISTINCT ${rooms.id})::int`,
      occupied_rooms: sql<number>`COALESCE(SUM(CASE WHEN ${rooms.status} = 'occupied' THEN 1 ELSE 0 END), 0)::int`,
    })
    .from(properties)
    .innerJoin(users, eq(properties.landlord_id, users.id))
    .leftJoin(addresses, eq(properties.address_id, addresses.id))
    .leftJoin(rooms, and(eq(properties.id, rooms.property_id), isNull(rooms.deleted_at)))
    .where(
      and(
        eq(properties.id, propertyId),
        accessiblePropertyCondition(landlordId),
        isNull(properties.deleted_at)
      )
    )
    .groupBy(
      properties.id,
      properties.title,
      properties.description,
      properties.property_type,
      properties.gender_preference,
      addresses.address_line_1,
      addresses.latitude,
      addresses.longitude,
      addresses.city,
      addresses.province,
      properties.price,
      properties.deposit,
      properties.advance,
      properties.min_stay,
      properties.property_rules,
      properties.status,
      properties.listing_moderation_status,
      properties.landlord_id,
      users.first_name,
      users.last_name,
      users.email,
      properties.created_at
    )
    .limit(1);

  if (!property) {
    return null;
  }

  const isOwner = property.role === 'owner';
  const [amenities, photos, authorizedLandlords] = await Promise.all([
    listLandlordAmenities(db, [propertyId]),
    listLandlordPhotos(db, [propertyId]),
    isOwner ? listAuthorizedLandlords(db, propertyId) : Promise.resolve([]),
  ]);

  return {
    property: property as LandlordPropertyDetailRow,
    amenities: amenities.get(propertyId) ?? [],
    photos: photos.get(propertyId) ?? [],
    authorized_landlords: authorizedLandlords,
  };
}
