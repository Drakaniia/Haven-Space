import { listAmenities, listPropertyPhotos, type PropertyPhotoRow } from './listing-relations';

export interface MapPropertyRow {
  id: number;
  name: string;
  description: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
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

export async function listAllMapProperties(db: D1Database): Promise<MapPropertiesResult> {
  const propertiesResult = await db
    .prepare(
      `
        SELECT
          p.id,
          p.title as name,
          p.description,
          a.address_line_1 as address,
          a.latitude,
          a.longitude,
          p.price,
          p.status,
          p.listing_moderation_status,
          p.created_at,
          p.landlord_id,
          a.city,
          a.province,
          COUNT(DISTINCT r.id) as rooms_count,
          COALESCE(SUM(CASE WHEN r.status = 'occupied' THEN 1 ELSE 0 END), 0) as occupied_rooms,
          u.first_name as landlord_first_name,
          u.last_name as landlord_last_name,
          lp.boarding_house_name as landlord_business_name
        FROM properties p
        LEFT JOIN addresses a ON p.address_id = a.id
        LEFT JOIN rooms r ON p.id = r.property_id
          AND r.deleted_at IS NULL
        LEFT JOIN users u ON u.id = p.landlord_id
        LEFT JOIN landlord_profiles lp ON lp.user_id = p.landlord_id
        WHERE p.deleted_at IS NULL
          AND p.status IN ('available', 'active')
          AND p.listing_moderation_status = 'published'
          AND a.latitude IS NOT NULL
          AND a.longitude IS NOT NULL
        GROUP BY
          p.id,
          p.title,
          p.description,
          a.address_line_1,
          a.latitude,
          a.longitude,
          p.price,
          p.status,
          p.listing_moderation_status,
          p.created_at,
          p.landlord_id,
          a.city,
          a.province,
          u.first_name,
          u.last_name,
          lp.boarding_house_name
        ORDER BY p.created_at DESC
      `
    )
    .all<MapPropertyRow>();

  const properties = propertiesResult.results ?? [];
  const propertyIds = properties.map(property => Number(property.id));
  const [amenities, propertyPhotos] = await Promise.all([
    listAmenities(db, propertyIds),
    listPropertyPhotos(db, propertyIds),
  ]);

  return {
    properties,
    amenities,
    propertyPhotos,
  };
}
