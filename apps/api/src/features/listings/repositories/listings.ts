import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import { addresses, amenities, properties, users, type Database } from '../../../db';
import {
  groupRows,
  listAmenities,
  listPropertyPhotos,
  listRoomPhotos,
  listRooms,
  type PropertyPhotoRow,
  type RoomRow,
} from './listing-relations';

const PLACEHOLDER_IMAGE = '/assets/images/placeholder-room.svg';

export interface PublicListingFilters {
  search: string;
  priceMin: number | null;
  priceMax: number | null;
  sortBy: string;
  limit: number;
  offset: number;
  /**
   * Required amenities, one ILIKE pattern list each: a listing must have an amenity matching at
   * least one pattern of every list (so "Aircon" and "Air conditioning" both count as one).
   */
  amenities?: string[][];
}

export interface PublicPropertyRow {
  id: number;
  title: string;
  description: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  price: number;
  latitude: number | null;
  longitude: number | null;
  listing_moderation_status: string;
  created_at: string | null;
  landlord_id: number;
  landlord_first_name: string | null;
  landlord_last_name: string | null;
}

export interface DetailPropertyRow extends PublicPropertyRow {
  property_type: string | null;
  deposit: number | string | null;
  advance: string | null;
  min_stay: string | null;
  house_rules: unknown;
  gender_preference: string | null;
  property_rules: string | null;
}

export interface PublicListingsResult {
  properties: PublicPropertyRow[];
  amenities: Map<number, string[]>;
  propertyPhotos: Map<number, PropertyPhotoRow[]>;
  rooms: Map<number, RoomRow[]>;
  roomPhotos: Map<number, string[]>;
  totalCount: number;
}

export interface PublicListingDetailResult {
  property: DetailPropertyRow;
  amenities: string[];
  propertyPhotos: PropertyPhotoRow[];
  rooms: RoomRow[];
  roomPhotos: Map<number, string[]>;
  landlordProperties: number;
}

function publicListingsWhere(filters: PublicListingFilters): SQL | undefined {
  // Both axes, not just moderation (`edit-listing-property-info` D17/R13): a
  // publicly approved listing the landlord has since unpublished (or left as a
  // draft) must not be browsable. `active` is tolerated for legacy rows, matching
  // the map query.
  const conditions: Array<SQL | undefined> = [
    isNull(properties.deleted_at),
    eq(properties.listing_moderation_status, 'published'),
    inArray(properties.status, ['available', 'active']),
  ];

  if (filters.search) {
    // Match against the location columns too (city/province), and treat commas as
    // separate terms so "Sampaloc, Manila" (as sent by the popular-location chips)
    // matches a property whose city is Sampaloc and province is Manila.
    const terms = filters.search
      .split(',')
      .map(term => term.trim())
      .filter(Boolean);

    for (const term of terms) {
      const searchParam = `%${term}%`;
      conditions.push(
        or(
          ilike(properties.title, searchParam),
          ilike(addresses.address_line_1, searchParam),
          ilike(properties.description, searchParam),
          ilike(addresses.city, searchParam),
          ilike(addresses.province, searchParam)
        )
      );
    }
  }

  if (filters.priceMin !== null) {
    conditions.push(gte(properties.price, filters.priceMin));
  }

  if (filters.priceMax !== null) {
    conditions.push(lte(properties.price, filters.priceMax));
  }

  for (const patterns of filters.amenities ?? []) {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM ${amenities} WHERE ${amenities.property_id} = ${
        properties.id
      } AND ${or(...patterns.map(pattern => ilike(amenities.amenity_name, pattern)))})`
    );
  }

  return and(...conditions);
}

function sortOrder(sortBy: string) {
  switch (sortBy) {
    case 'price-low':
      return asc(properties.price);
    case 'price-high':
      return desc(properties.price);
    case 'newest':
    default:
      return desc(properties.created_at);
  }
}

export async function listPublicListings(
  db: Database,
  filters: PublicListingFilters
): Promise<PublicListingsResult> {
  const whereClause = publicListingsWhere(filters);

  const [countRow] = await db
    .select({ total_count: count() })
    .from(properties)
    .leftJoin(addresses, eq(properties.address_id, addresses.id))
    .where(whereClause);

  const propertyRows = await db
    .select({
      id: properties.id,
      title: properties.title,
      description: properties.description,
      address: addresses.address_line_1,
      city: addresses.city,
      province: addresses.province,
      price: properties.price,
      latitude: addresses.latitude,
      longitude: addresses.longitude,
      listing_moderation_status: properties.listing_moderation_status,
      created_at: properties.created_at,
      landlord_id: properties.landlord_id,
      landlord_first_name: users.first_name,
      landlord_last_name: users.last_name,
    })
    .from(properties)
    .leftJoin(users, eq(properties.landlord_id, users.id))
    .leftJoin(addresses, eq(properties.address_id, addresses.id))
    .where(whereClause)
    .orderBy(sortOrder(filters.sortBy))
    .limit(filters.limit)
    .offset(filters.offset);

  const propertyIds = propertyRows.map(property => Number(property.id));
  const [amenitiesMap, propertyPhotosMap, roomRows] = await Promise.all([
    listAmenities(db, propertyIds),
    listPropertyPhotos(db, propertyIds),
    listRooms(db, propertyIds),
  ]);
  const roomsMap = groupRows(roomRows, row => Number(row.property_id));
  const roomPhotosMap = await listRoomPhotos(
    db,
    roomRows.map(room => Number(room.id))
  );

  return {
    properties: propertyRows,
    amenities: amenitiesMap,
    propertyPhotos: propertyPhotosMap,
    rooms: roomsMap,
    roomPhotos: roomPhotosMap,
    totalCount: Number(countRow?.total_count ?? 0),
  };
}

export async function getPublicListingDetail(
  db: Database,
  propertyId: number
): Promise<PublicListingDetailResult | null> {
  const [property] = await db
    .select({
      id: properties.id,
      title: properties.title,
      description: properties.description,
      property_type: properties.property_type,
      address: addresses.address_line_1,
      city: addresses.city,
      province: addresses.province,
      latitude: addresses.latitude,
      longitude: addresses.longitude,
      price: properties.price,
      listing_moderation_status: properties.listing_moderation_status,
      created_at: properties.created_at,
      landlord_id: properties.landlord_id,
      deposit: properties.deposit,
      advance: properties.advance,
      min_stay: properties.min_stay,
      house_rules: properties.house_rules,
      gender_preference: properties.gender_preference,
      property_rules: properties.property_rules,
      landlord_first_name: users.first_name,
      landlord_last_name: users.last_name,
    })
    .from(properties)
    .leftJoin(addresses, eq(properties.address_id, addresses.id))
    .leftJoin(users, eq(properties.landlord_id, users.id))
    .where(
      and(
        eq(properties.id, propertyId),
        isNull(properties.deleted_at),
        eq(properties.listing_moderation_status, 'published'),
        inArray(properties.status, ['available', 'active'])
      )
    )
    .limit(1);

  if (!property) {
    return null;
  }

  const [amenitiesMap, propertyPhotosMap, roomRows, landlordPropertiesRows] = await Promise.all([
    listAmenities(db, [propertyId]),
    listPropertyPhotos(db, [propertyId]),
    listRooms(db, [propertyId]),
    db
      .select({ property_count: count() })
      .from(properties)
      .where(
        and(
          eq(properties.landlord_id, property.landlord_id),
          isNull(properties.deleted_at),
          eq(properties.listing_moderation_status, 'published')
        )
      ),
  ]);
  const roomPhotosMap = await listRoomPhotos(
    db,
    roomRows.map(room => Number(room.id))
  );

  return {
    property,
    amenities: amenitiesMap.get(propertyId) ?? [],
    propertyPhotos: propertyPhotosMap.get(propertyId) ?? [],
    rooms: roomRows,
    roomPhotos: roomPhotosMap,
    landlordProperties: Number(landlordPropertiesRows[0]?.property_count ?? 0),
  };
}

export { PLACEHOLDER_IMAGE };
