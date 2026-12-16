import { test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_URL,
  DEFAULT_MAP_ZOOM,
  MAP_LOCATION_QUERY,
  USER_LOCATION_MAP_ZOOM,
  addressFromMapboxFeature,
  mapUrlForCoordinates,
  osmEmbedUrl,
  osmEmbedUrlAtZoom,
} from '../../src/features/rooms/maps';
import {
  GEOLOCATION_TIMEOUT_MS,
  LOCATION_OPT_IN_KEY,
  hasLocationOptIn,
  type UserCoordinates,
} from '../../src/features/rooms/geolocation';
import { useMapLocation } from '../../src/features/rooms/use-map-location';
import { MAP_ROUTES, SRC_DIR, sourceFiles } from './maps.fixtures';

// --- Static locale (spec `auth-hero-map-locale`) -------------------------------------------

test('the canonical map locale is Malaybalay, Bukidnon', () => {
  expect(MAP_LOCATION_QUERY).toBe('Malaybalay, Bukidnon');
});

/** The `bbox` of an OSM embed URL as [west, south, east, north]. */
function bboxOf(url: string): number[] {
  const bbox = new URL(url).searchParams.get('bbox');
  expect(typeof bbox).toBe('string');
  return (bbox as string).split(',').map(Number);
}

test('the default map URL is an OpenStreetMap embed pinned on the locale at city zoom', () => {
  expect(DEFAULT_MAP_ZOOM).toBe(13);
  expect(DEFAULT_MAP_URL?.startsWith('https://www.openstreetmap.org/export/embed.html?')).toBe(
    true
  );
  expect(DEFAULT_MAP_URL).toBe(
    osmEmbedUrlAtZoom(DEFAULT_MAP_CENTER.latitude, DEFAULT_MAP_CENTER.longitude, DEFAULT_MAP_ZOOM)
  );
  expect(new URL(DEFAULT_MAP_URL).searchParams.get('marker')).toBe(
    `${DEFAULT_MAP_CENTER.latitude},${DEFAULT_MAP_CENTER.longitude}`
  );
});

test('osmEmbedUrlAtZoom centres the box on the point and tightens it per zoom level', () => {
  const [west, south, east, north] = bboxOf(osmEmbedUrlAtZoom(8.1575, 125.1278, 13));
  expect((west + east) / 2).toBeCloseTo(125.1278, 5);
  expect((south + north) / 2).toBeCloseTo(8.1575, 5);

  const wide = bboxOf(osmEmbedUrlAtZoom(8.1575, 125.1278, 13));
  const tight = bboxOf(osmEmbedUrlAtZoom(8.1575, 125.1278, 14));
  expect(tight[2] - tight[0]).toBeCloseTo((wide[2] - wide[0]) / 2, 5);
  expect(tight[3] - tight[1]).toBeCloseTo((wide[3] - wide[1]) / 2, 5);
});

test('no source file embeds or links Google Maps any more', () => {
  const offenders = sourceFiles(SRC_DIR).filter(file =>
    /google\.[a-z.]+\/maps|maps\.google\./.test(readFileSync(file, 'utf8'))
  );
  expect(offenders).toEqual([]);
});

test('every map route renders the shared embed, not a literal URL', () => {
  for (const route of MAP_ROUTES) {
    const source = readFileSync(join(SRC_DIR, route), 'utf8');
    expect(source).toContain('<MapEmbed');
    expect(source).not.toContain('<iframe');
    expect(source).not.toContain('https://www.google.com/maps');
  }
});

test('the shared embed uses Mapbox GL JS with the default locale center', () => {
  const embed = readFileSync(join(SRC_DIR, 'features/rooms/components/MapEmbed.tsx'), 'utf8');
  expect(embed).toContain('mapbox-gl');
  expect(embed).toContain('DEFAULT_MAP_CENTER');
  expect(embed).not.toContain('<iframe');
  expect(embed).not.toContain('openstreetmap.org');
});

test('no source file still hardcodes the old nationwide map search', () => {
  const offenders = sourceFiles(SRC_DIR).filter(file =>
    readFileSync(file, 'utf8').includes('boarding+house+Philippines')
  );
  expect(offenders).toEqual([]);
});

// --- Runtime coordinates (spec `map-use-location`) -----------------------------------------

test('the user-location zoom is neighbourhood level, tighter than the default', () => {
  expect(USER_LOCATION_MAP_ZOOM).toBe(15);
  expect(USER_LOCATION_MAP_ZOOM).toBeGreaterThan(DEFAULT_MAP_ZOOM);
});

test('mapUrlForCoordinates pins raw coordinates at the user zoom', () => {
  const url = mapUrlForCoordinates(8.1575, 125.1275);
  expect(url?.startsWith('https://www.openstreetmap.org/export/embed.html?')).toBe(true);
  expect(new URL(url).searchParams.get('marker')).toBe('8.1575,125.1275');
  expect(url).toBe(osmEmbedUrlAtZoom(8.1575, 125.1275, USER_LOCATION_MAP_ZOOM));
  // The default locale must not leak into a coordinate URL.
  expect(url).not.toBe(DEFAULT_MAP_URL);
});

test('mapUrlForCoordinates handles negative coordinates and a custom zoom', () => {
  const url = mapUrlForCoordinates(-8.5, -125.25, 11);
  expect(new URL(url).searchParams.get('marker')).toBe('-8.5,-125.25');
  expect(url).toBe(osmEmbedUrlAtZoom(-8.5, -125.25, 11));
  const [west, south, east, north] = bboxOf(url);
  expect((west + east) / 2).toBeCloseTo(-125.25, 5);
  expect((south + north) / 2).toBeCloseTo(-8.5, 5);
});

test('a pin drop fills street, city and province from a Philippine Mapbox v6 geocode', () => {
  expect(
    addressFromMapboxFeature({
      properties: {
        context: {
          address: { name: '12 Rizal Street', address_number: '12', street_name: 'Rizal Street' },
          neighborhood: { name: 'Barangay 9' },
          place: { name: 'Malaybalay' },
          district: { name: 'Bukidnon' },
          region: { name: 'Northern Mindanao' },
        },
      },
    })
  ).toEqual({ street: '12 Rizal Street, Barangay 9', city: 'Malaybalay', province: 'Bukidnon' });

  // Locality/region fallbacks and an empty feature.
  expect(
    addressFromMapboxFeature({
      properties: {
        context: {
          locality: { name: 'Poblacion' },
          place: { name: 'Valencia' },
          region: { name: 'Bukidnon' },
        },
      },
    })
  ).toEqual({ street: 'Poblacion', city: 'Valencia', province: 'Bukidnon' });
  expect(addressFromMapboxFeature(null)).toEqual({ street: '', city: '', province: '' });
});

test('the listing picker sends the pin with the create and edit payloads', () => {
  const create = readFileSync(join(SRC_DIR, 'routes/landlord/listings/create.tsx'), 'utf8');
  const edit = readFileSync(
    join(SRC_DIR, 'features/properties/components/EditListingFormFields.tsx'),
    'utf8'
  );

  expect(create).toContain('<LocationPicker');
  expect(create).toContain('propertyLatitude: point?.latitude');
  expect(edit).toContain('<LocationPicker');
});

test('osmEmbedUrl keeps the listing-detail embed shape', () => {
  const url = osmEmbedUrl(8.1575, 125.1275);
  expect(url).toContain('https://www.openstreetmap.org/export/embed.html');
  expect(url).toContain('layer=mapnik');
  expect(url).toContain('marker=8.1575,125.1275');
  expect(url).toContain('bbox=');
});

// --- The hook ------------------------------------------------------------------------------

/**
 * happy-dom has no real geolocation, so the hook is exercised against a stub that answers
 * synchronously. Returns a counter so a test can assert nothing was fetched at all.
 */
function stubGeolocation(result: { coordinates?: UserCoordinates; fail?: boolean }) {
  const state = { calls: 0, options: [] as (PositionOptions | undefined)[] };
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition(
        onSuccess: (position: unknown) => void,
        onError?: (error: unknown) => void,
        options?: PositionOptions
      ) {
        state.calls += 1;
        state.options.push(options);
        if (result.fail) {
          onError?.({ code: 1, message: 'denied' });
          return;
        }
        onSuccess({ coords: result.coordinates ?? { latitude: 8.1575, longitude: 125.1275 } });
      },
    },
  });
  return state;
}

function removeGeolocation() {
  // The unsupported-browser case: the property must be genuinely absent.
  delete (navigator as unknown as Record<string, unknown>).geolocation;
}

function resetLocationState() {
  localStorage.removeItem(LOCATION_OPT_IN_KEY);
}

test('the control is hidden when the browser cannot serve a position', async () => {
  removeGeolocation();
  resetLocationState();

  const { result } = renderHook(() => useMapLocation());
  await waitFor(() => expect(result.current.supported).toBe(false));
  expect(result.current.status).toBe('idle');
  expect(result.current.coordinates).toBeNull();
});

test('using the location activates the map and remembers the opt-in', async () => {
  stubGeolocation({ coordinates: { latitude: 8.1575, longitude: 125.1275 } });
  resetLocationState();

  const { result } = renderHook(() => useMapLocation());
  await waitFor(() => expect(result.current.supported).toBe(true));

  await act(async () => {
    result.current.useMyLocation();
  });

  await waitFor(() => expect(result.current.status).toBe('active'));
  expect(result.current.coordinates).toEqual({ latitude: 8.1575, longitude: 125.1275 });
  expect(localStorage.getItem(LOCATION_OPT_IN_KEY)).toBe('1');
});

test('every lookup carries a timeout so the control cannot spin forever', async () => {
  const stub = stubGeolocation({ coordinates: { latitude: 8.1575, longitude: 125.1275 } });
  resetLocationState();

  const { result } = renderHook(() => useMapLocation());
  await waitFor(() => expect(result.current.supported).toBe(true));

  await act(async () => {
    result.current.useMyLocation();
  });
  await waitFor(() => expect(result.current.status).toBe('active'));

  // Without a browser-side cap a stalled provider leaves the request pending and the button
  // stuck on "Locating…" (spec R3.4).
  expect(stub.options).toHaveLength(1);
  expect(stub.options[0]?.timeout).toBe(GEOLOCATION_TIMEOUT_MS);
});

test('a denied lookup stays on the default and writes no opt-in', async () => {
  stubGeolocation({ fail: true });
  resetLocationState();

  const { result } = renderHook(() => useMapLocation());
  await waitFor(() => expect(result.current.supported).toBe(true));

  await act(async () => {
    result.current.useMyLocation();
  });

  await waitFor(() => expect(result.current.status).toBe('idle'));
  expect(result.current.coordinates).toBeNull();
  expect(hasLocationOptIn()).toBe(false);
});

test('a remembered opt-in auto-applies fresh coordinates on mount', async () => {
  stubGeolocation({ coordinates: { latitude: 10.5, longitude: 122.5 } });
  resetLocationState();
  localStorage.setItem(LOCATION_OPT_IN_KEY, '1');

  const { result } = renderHook(() => useMapLocation());

  await waitFor(() => expect(result.current.status).toBe('active'));
  expect(result.current.coordinates).toEqual({ latitude: 10.5, longitude: 122.5 });
});

test('a failing lookup on mount keeps the stored opt-in', async () => {
  stubGeolocation({ fail: true });
  resetLocationState();
  localStorage.setItem(LOCATION_OPT_IN_KEY, '1');

  const { result } = renderHook(() => useMapLocation());
  await waitFor(() => expect(result.current.supported).toBe(true));

  // Give the rejected lookup a turn to settle, then confirm nothing was downgraded.
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(result.current.status).toBe('idle');
  expect(hasLocationOptIn()).toBe(true);
});

test('reset clears the opt-in and returns to the default view', async () => {
  stubGeolocation({ coordinates: { latitude: 8.1575, longitude: 125.1275 } });
  resetLocationState();

  const { result } = renderHook(() => useMapLocation());
  await waitFor(() => expect(result.current.supported).toBe(true));

  await act(async () => {
    result.current.useMyLocation();
  });
  await waitFor(() => expect(result.current.status).toBe('active'));

  await act(async () => {
    result.current.reset();
  });

  expect(result.current.status).toBe('idle');
  expect(result.current.coordinates).toBeNull();
  expect(hasLocationOptIn()).toBe(false);
});

test("autoApply: false keeps the surface's own default on mount", async () => {
  const stub = stubGeolocation({ coordinates: { latitude: 8.1575, longitude: 125.1275 } });
  resetLocationState();
  localStorage.setItem(LOCATION_OPT_IN_KEY, '1');

  // The listing map's default is the listing, so a remembered opt-in must not override it until
  // the user clicks the control.
  const { result } = renderHook(() => useMapLocation({ autoApply: false }));
  await waitFor(() => expect(result.current.supported).toBe(true));

  expect(stub.calls).toBe(0);
  expect(result.current.status).toBe('idle');

  await act(async () => {
    result.current.useMyLocation();
  });
  await waitFor(() => expect(result.current.status).toBe('active'));
});

test('no lookup runs on mount without an opt-in', async () => {
  const stub = stubGeolocation({ coordinates: { latitude: 8.1575, longitude: 125.1275 } });
  resetLocationState();

  const { result } = renderHook(() => useMapLocation());
  await waitFor(() => expect(result.current.supported).toBe(true));

  expect(stub.calls).toBe(0);
  expect(result.current.status).toBe('idle');
});
