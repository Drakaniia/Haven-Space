/**
 * Canonical map locale (spec `auth-hero-map-locale`).
 *
 * Every embedded map page (`/maps`, `/landlord/maps`) and the map dialogs used to
 * hardcode its own nationwide search URL, so they drifted and none of them showed a
 * meaningful location. Keeping the location and zoom in one module means the pin, the zoom and
 * the page copy can only change together — prefer these constants over literal map URLs.
 *
 * Every static map embed (`MapEmbed`, listing detail) uses OpenStreetMap. Interactive maps
 * (`ListingMap`, `LocationPicker`) use Mapbox GL JS and Geocoding API v6 (`VITE_MAPBOX_ACCESS_TOKEN`).
 */

export const DEFAULT_MAPBOX_STYLE = 'mapbox://styles/mapbox/streets-v12';

export function getMapboxAccessToken(): string {
  const token = (import.meta.env?.VITE_MAPBOX_ACCESS_TOKEN as string | undefined) ?? '';
  return token.trim();
}

export function getMapboxStyle(): string {
  const style = (import.meta.env?.VITE_MAPBOX_STYLE as string | undefined) ?? '';
  return style.trim() || DEFAULT_MAPBOX_STYLE;
}

/** The place every embedded map pins. Also used in the map pages' copy. */
export const MAP_LOCATION_QUERY = 'Malaybalay, Bukidnon';

/** `MAP_LOCATION_QUERY` as coordinates: where the listing location picker opens. */
export const DEFAULT_MAP_CENTER = { latitude: 8.1575, longitude: 125.1278 };

/** City-level zoom: the pin stays readable with the surrounding area still in frame. */
export const DEFAULT_MAP_ZOOM = 13;

/**
 * Malaybalay administrative extent, from OpenStreetMap relation 13434541.
 * A rectangular navigation limit, not a cadastral/city-boundary polygon.
 */
export const MALAYBALAY_MAP_BOUNDS: [[number, number], [number, number]] = [
  [7.9443801, 124.9222279],
  [8.3361357, 125.4132356],
];

/** Only coordinates within the browse map's Malaybalay extent may receive price pins. */
export function isWithinMalaybalay(latitude: number, longitude: number): boolean {
  const [[south, west], [north, east]] = MALAYBALAY_MAP_BOUNDS;
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= south &&
    latitude <= north &&
    longitude >= west &&
    longitude <= east
  );
}

const OSM_EMBED_BASE = 'https://www.openstreetmap.org/export/embed.html';

/**
 * The embed frame size the zoom-to-bbox conversion assumes. OSM embeds take a bounding box, not
 * a zoom, so a zoom is turned into the box a frame of roughly this size shows at that zoom.
 */
const EMBED_HALF_WIDTH_PX = 512;
const EMBED_HALF_HEIGHT_PX = 300;

/** Six decimals (~10 cm) keeps the URLs short without moving the pin. */
function coord(value: number): string {
  return Number(value.toFixed(6)).toString();
}

/**
 * OpenStreetMap embed centred on a point at a slippy-map zoom, with a marker on the point.
 * Web Mercator: a 256 px tile spans 360° of longitude at zoom 0, halving per level, and a degree
 * of latitude is `cos(lat)` as wide on screen as near the equator.
 */
export function osmEmbedUrlAtZoom(latitude: number, longitude: number, zoom: number): string {
  const degreesPerPx = 360 / (256 * 2 ** zoom);
  const halfLng = degreesPerPx * EMBED_HALF_WIDTH_PX;
  const halfLat = degreesPerPx * Math.cos((latitude * Math.PI) / 180) * EMBED_HALF_HEIGHT_PX;
  const bbox = [
    coord(longitude - halfLng),
    coord(latitude - halfLat),
    coord(longitude + halfLng),
    coord(latitude + halfLat),
  ].join(',');

  return `${OSM_EMBED_BASE}?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${coord(
    latitude
  )},${coord(longitude)}`;
}

/** OpenStreetMap embed pinned on `MAP_LOCATION_QUERY` (`DEFAULT_MAP_CENTER`) at city zoom. */
export const DEFAULT_MAP_URL = osmEmbedUrlAtZoom(
  DEFAULT_MAP_CENTER.latitude,
  DEFAULT_MAP_CENTER.longitude,
  DEFAULT_MAP_ZOOM
);

/**
 * Neighbourhood-level zoom for the map once it follows the user (spec `map-use-location` D10).
 * Tighter than `DEFAULT_MAP_ZOOM` because a street-level pin is only useful if the streets are
 * readable; the surrounding houses are a small pan away rather than out of frame.
 */
export const USER_LOCATION_MAP_ZOOM = 15;

/**
 * OpenStreetMap embed URL pinned on raw coordinates.
 *
 * A *builder* rather than a constant (unlike `DEFAULT_MAP_URL`): the user's position is runtime
 * data, so the URL cannot exist at module scope (spec R2).
 */
export function mapUrlForCoordinates(
  latitude: number,
  longitude: number,
  zoom: number = USER_LOCATION_MAP_ZOOM
): string {
  return osmEmbedUrlAtZoom(latitude, longitude, zoom);
}

/**
 * Bbox half-extents for the listing-detail OpenStreetMap embed, as before this module owned it
 * (`RoomDetailView`'s local `MapEmbed`) — moved here so the listing bbox and the user bbox are
 * built the same way.
 */
const OSM_LAT_SPAN = 0.009;
const OSM_LNG_SPAN = 0.012;

/** The address parts a pin drop fills in on the listing form. */
export interface PickedAddress {
  street: string;
  city: string;
  province: string;
}

export interface MapboxGeocodeFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    context?: {
      address?: { name?: string; address_number?: string; street_name?: string };
      street?: { name?: string };
      neighborhood?: { name?: string };
      locality?: { name?: string };
      place?: { name?: string };
      district?: { name?: string };
      region?: { name?: string };
    };
  };
}

/**
 * A Mapbox Geocoding API v6 feature as the form's street/city/province. Philippine results put
 * the barangay in `neighborhood`/`locality`, the city in `place`, and the province in `district`
 * or `region`.
 */
export function addressFromMapboxFeature(
  feature: MapboxGeocodeFeature | null | undefined
): PickedAddress {
  const ctx = feature?.properties?.context;
  const addressLine =
    ctx?.address?.name ||
    [ctx?.address?.address_number, ctx?.address?.street_name ?? ctx?.street?.name]
      .filter(Boolean)
      .join(' ');
  const barangay = ctx?.neighborhood?.name ?? ctx?.locality?.name ?? '';
  const streetParts = [addressLine, barangay].filter(
    (part, idx, arr) =>
      Boolean(part) && (idx === 0 || !arr[0].toLowerCase().includes(part.toLowerCase()))
  );

  return {
    street: streetParts.join(', '),
    city: ctx?.place?.name ?? '',
    province: ctx?.district?.name ?? ctx?.region?.name ?? '',
  };
}

/** OpenStreetMap embed centred on a point, with a marker on it. */
export function osmEmbedUrl(latitude: number, longitude: number): string {
  const bbox = `${longitude - OSM_LNG_SPAN},${latitude - OSM_LAT_SPAN},${
    longitude + OSM_LNG_SPAN
  },${latitude + OSM_LAT_SPAN}`;
  return `${OSM_EMBED_BASE}?bbox=${encodeURIComponent(
    bbox
  )}&layer=mapnik&marker=${latitude},${longitude}`;
}
