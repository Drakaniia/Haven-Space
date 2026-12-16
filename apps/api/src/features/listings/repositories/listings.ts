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
  house_rules: string | null;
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

function publicListingsWhere(filters: PublicListingFilters): {
  clause: string;
  params: Array<string | number>;
} {
  // Both axes, not just moderation (`edit-listing-property-info` D17/R13): a
  // publicly approved listing the landlord has since unpublished (or left as a
  // draft) must not be browsable. `active` is tolerated for legacy rows, matching
  // the map query.
  const conditions = [
    'p.deleted_at IS NULL',
    "p.listing_moderation_status = 'published'",
    "p.status IN ('available', 'active')",
  ];
  const params: Array<string | number> = [];

  if (filters.search) {
    // Match against the location columns too (city/province), and treat commas as
    // separate terms so "Sampaloc, Manila" (as sent by the popular-location chips)
    // matches a property whose city is Sampaloc and province is Manila.
    const terms = filters.search
      .split(',')
      .map(term => term.trim())
      .filter(Boolean);

    for (const term of terms) {
      conditions.push(
        '(p.title LIKE ? OR a.address_line_1 LIKE ? OR p.description LIKE ? OR a.city LIKE ? OR a.province LIKE ?)'
      );
      const searchParam = `%${term}%`;
      params.push(searchParam, searchParam, searchParam, searchParam, searchParam);
    }
  }

  if (filters.priceMin !== null) {
    conditions.push('p.price >= ?');
    params.push(filters.priceMin);
  }

  if (filters.priceMax !== null) {
    conditions.push('p.price <= ?');
    params.push(filters.priceMax);
  }

  return {
    clause: `WHERE ${conditions.join(' AND ')}`,
    params,
  };
}

function sortClause(sortBy: string): string {
  switch (sortBy) {
    case 'price-low':
      return 'ORDER BY p.price ASC';
    case 'price-high':
      return 'ORDER BY p.price DESC';
    case 'newest':
    default:
      return 'ORDER BY p.created_at DESC';
  }
}

export async function listPublicListings(
  db: D1Database,
  filters: PublicListingFilters
): Promise<PublicListingsResult> {
  const where = publicListingsWhere(filters);
  const count = await db
    .prepare(
      `
        SELECT COUNT(*) as total_count
        FROM properties p
        LEFT JOIN addresses a ON p.address_id = a.id
        ${where.clause}
      `
    )
    .bind(...where.params)
    .first<{ total_count: number }>();

  const propertiesResult = await db
    .prepare(
      `
        SELECT
          p.id,
          p.title,
          p.description,
          a.address_line_1 as address,
          a.city,
          a.province,
          p.price,
          a.latitude,
          a.longitude,
          p.listing_moderation_status,
          p.created_at,
          p.landlord_id,
          u.first_name as landlord_first_name,
          u.last_name as landlord_last_name
        FROM properties p
        LEFT JOIN users u ON p.landlord_id = u.id
        LEFT JOIN addresses a ON p.address_id = a.id
        ${where.clause}
        ${sortClause(filters.sortBy)}
        LIMIT ? OFFSET ?
      `
    )
    .bind(...where.params, filters.limit, filters.offset)
    .all<PublicPropertyRow>();

  const properties = propertiesResult.results ?? [];
  const propertyIds = properties.map(property => Number(property.id));
  const [amenities, propertyPhotos, roomRows] = await Promise.all([
    listAmenities(db, propertyIds),
    listPropertyPhotos(db, propertyIds),
    listRooms(db, propertyIds),
  ]);
  const rooms = groupRows(roomRows, row => Number(row.property_id));
  const roomPhotos = await listRoomPhotos(
    db,
    roomRows.map(room => Number(room.id))
  );

  return {
    properties,
    amenities,
    propertyPhotos,
    rooms,
    roomPhotos,
    totalCount: Number(count?.total_count ?? 0),
  };
}

export async function getPublicListingDetail(
  db: D1Database,
  propertyId: number
): Promise<PublicListingDetailResult | null> {
  const property = await db
    .prepare(
      `
        SELECT
          p.id,
          p.title,
          p.description,
          p.property_type,
          a.address_line_1 as address,
          a.city,
          a.province,
          a.latitude,
          a.longitude,
          p.price,
          p.listing_moderation_status,
          p.created_at,
          p.landlord_id,
          p.deposit,
          p.advance,
          p.min_stay,
          p.house_rules,
          p.gender_preference,
          p.property_rules,
          u.first_name as landlord_first_name,
          u.last_name as landlord_last_name
        FROM properties p
        LEFT JOIN addresses a ON p.address_id = a.id
        LEFT JOIN users u ON p.landlord_id = u.id
        WHERE p.id = ?
          AND p.deleted_at IS NULL
          AND p.listing_moderation_status = 'published'
          AND p.status IN ('available', 'active')
        LIMIT 1
      `
    )
    .bind(propertyId)
    .first<DetailPropertyRow>();

  if (!property) {
    return null;
  }

  const [amenities, propertyPhotos, rooms, landlordProperties] = await Promise.all([
    listAmenities(db, [propertyId]),
    listPropertyPhotos(db, [propertyId]),
    listRooms(db, [propertyId]),
    db
      .prepare(
        `
          SELECT COUNT(*) as property_count
          FROM properties
          WHERE landlord_id = ?
            AND deleted_at IS NULL
            AND listing_moderation_status = 'published'
        `
      )
      .bind(property.landlord_id)
      .first<{ property_count: number }>(),
  ]);
  const roomPhotos = await listRoomPhotos(
    db,
    rooms.map(room => Number(room.id))
  );

  return {
    property,
    amenities: amenities.get(propertyId) ?? [],
    propertyPhotos: propertyPhotos.get(propertyId) ?? [],
    rooms,
    roomPhotos,
    landlordProperties: Number(landlordProperties?.property_count ?? 0),
  };
}

export { PLACEHOLDER_IMAGE };
