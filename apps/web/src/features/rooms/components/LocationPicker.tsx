import { useEffect, useRef, useState } from 'react';
import type { Map as MapboxMap, MapMouseEvent, Marker } from 'mapbox-gl';

import { Button } from '../../../shared/ui/Button';
import { TextInput } from '../../../shared/ui/Field';
import {
  DEFAULT_MAP_CENTER,
  addressFromMapboxFeature,
  getMapboxAccessToken,
  getMapboxStyle,
  type MapboxGeocodeFeature,
  type PickedAddress,
} from '../maps';

export interface PickedPoint {
  latitude: number;
  longitude: number;
}

const MAPBOX_GEOCODE_V6 = 'https://api.mapbox.com/search/geocode/v6';

function createPinElement(): HTMLElement {
  const pin = document.createElement('span');
  pin.className =
    'block h-5 w-5 cursor-grab rounded-full border-[3px] border-white bg-primary shadow-md active:cursor-grabbing';
  return pin;
}

/**
 * Listing location picker: Mapbox GL JS map with Mapbox Geocoding API v6.
 * Click the map or drag the pin to set the property's coordinates; the street,
 * city and province are filled from Mapbox's reverse geocoder. The search box is
 * the keyboard path to the same result.
 *
 * Mapbox GL touches `window` and WebGL at runtime, so it loads in an effect, never during SSR.
 */
export function LocationPicker({
  value,
  onChange,
  onAddress,
  disabled = false,
}: {
  value: PickedPoint | null;
  onChange: (point: PickedPoint) => void;
  onAddress: (address: PickedAddress) => void;
  disabled?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapboxMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const place = useRef<(point: PickedPoint, lookUp: boolean) => void>(() => undefined);
  // Callbacks change every render; the map is built once and reads them from refs.
  const latest = useRef({ onChange, onAddress });
  latest.current = { onChange, onAddress };
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  const accessToken = getMapboxAccessToken();

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;

    void (async () => {
      const mapboxgl = (await import('mapbox-gl')).default;
      await import('mapbox-gl/dist/mapbox-gl.css');

      if (cancelled || !container.current || map.current) return;

      mapboxgl.accessToken = accessToken;
      const start = value ?? DEFAULT_MAP_CENTER;
      const instance = new mapboxgl.Map({
        container: container.current,
        style: getMapboxStyle(),
        center: [start.longitude, start.latitude],
        zoom: value ? 17 : 13,
        scrollZoom: false,
      });

      instance.addControl(new mapboxgl.NavigationControl({ showCompass: true }), 'top-right');
      if (!disabled) {
        instance.addControl(
          new mapboxgl.GeolocateControl({
            positionOptions: { enableHighAccuracy: true },
            trackUserLocation: false,
            showUserHeading: false,
          }),
          'top-right'
        );
      }

      place.current = (point, lookUp) => {
        if (!marker.current) {
          marker.current = new mapboxgl.Marker({
            element: createPinElement(),
            draggable: !disabled,
            anchor: 'bottom',
          })
            .setLngLat([point.longitude, point.latitude])
            .addTo(instance);

          marker.current.on('dragend', () => {
            const at = marker.current!.getLngLat();
            place.current({ latitude: at.lat, longitude: at.lng }, true);
          });
        } else {
          marker.current.setLngLat([point.longitude, point.latitude]);
        }

        const rounded = {
          latitude: Number(point.latitude.toFixed(6)),
          longitude: Number(point.longitude.toFixed(6)),
        };
        latest.current.onChange(rounded);

        if (lookUp) void reverseGeocode(rounded);
      };

      if (value) place.current(value, false);
      if (!disabled) {
        instance.on('click', (event: MapMouseEvent) =>
          place.current({ latitude: event.lngLat.lat, longitude: event.lngLat.lng }, true)
        );
      }

      map.current = instance;
      // The form may lay out after the map mounts; resize once it settles.
      window.setTimeout(() => instance.resize(), 0);
    })();

    return () => {
      cancelled = true;
      marker.current?.remove();
      marker.current = null;
      map.current?.remove();
      map.current = null;
    };
    // Built once per mount: later `value` changes come from the map itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, accessToken]);

  useEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver(() => {
      map.current?.resize();
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [accessToken]);

  async function reverseGeocode(point: PickedPoint) {
    if (!accessToken) return;
    setStatus('Looking up the address…');
    try {
      const params = new URLSearchParams({
        longitude: String(point.longitude),
        latitude: String(point.latitude),
        country: 'PH',
        limit: '1',
        access_token: accessToken,
      });
      const response = await fetch(`${MAPBOX_GEOCODE_V6}/reverse?${params.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      const payload = response.ok
        ? ((await response.json()) as { features?: MapboxGeocodeFeature[] })
        : null;
      const address = addressFromMapboxFeature(payload?.features?.[0]);

      if (address.street || address.city || address.province) {
        latest.current.onAddress(address);
        setStatus('Address filled from the pin. Edit it if anything is off.');
      } else {
        setStatus('Pin saved. No address found here, so type it in below.');
      }
    } catch {
      setStatus('Pin saved. The address lookup is unavailable, so type it in below.');
    }
  }

  async function search() {
    const text = query.trim();
    if (!text) return;
    if (!accessToken) {
      setStatus('Mapbox token is not configured. Enter the address manually below.');
      return;
    }

    setStatus('Searching…');
    try {
      const params = new URLSearchParams({
        q: text,
        country: 'PH',
        limit: '1',
        proximity: `${DEFAULT_MAP_CENTER.longitude},${DEFAULT_MAP_CENTER.latitude}`,
        access_token: accessToken,
      });
      const response = await fetch(`${MAPBOX_GEOCODE_V6}/forward?${params.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      const payload = response.ok
        ? ((await response.json()) as { features?: MapboxGeocodeFeature[] })
        : null;
      const hit = payload?.features?.[0];
      const coords = hit?.geometry?.coordinates;

      if (!hit || !coords) {
        setStatus('No match. Try a barangay, street or landmark, or click the map.');
        return;
      }

      const point = { latitude: Number(coords[1]), longitude: Number(coords[0]) };
      map.current?.flyTo({ center: [point.longitude, point.latitude], zoom: 17 });
      place.current(point, false);
      latest.current.onAddress(addressFromMapboxFeature(hit));
      setStatus('Pin placed. Drag it onto the exact building if needed.');
    } catch {
      setStatus('Search is unavailable right now. Click the map to place the pin.');
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {disabled ? null : (
        <div className="flex gap-2">
          <TextInput
            aria-label="Search for the property's location"
            placeholder="Search a street, barangay or landmark"
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void search();
              }
            }}
          />
          <Button type="button" variant="outline" onClick={() => void search()}>
            Find
          </Button>
        </div>
      )}

      {accessToken ? (
        <div
          ref={container}
          role="application"
          aria-label="Property location map. Click to place the pin."
          className="relative z-0 h-72 w-full overflow-hidden rounded-xl border border-border sm:h-96"
        />
      ) : (
        <div
          role="application"
          aria-label="Property location map unavailable"
          className="flex h-72 w-full items-center justify-center rounded-xl border border-border bg-subtle p-6 text-center text-sm text-gray-ink sm:h-96"
        >
          Map unavailable: set <code className="mx-1 font-mono">VITE_MAPBOX_ACCESS_TOKEN</code> to
          enable Mapbox.
        </div>
      )}

      <p aria-live="polite" className="text-xs text-gray-ink">
        {status ??
          (value
            ? `Pinned at ${value.latitude.toFixed(5)}, ${value.longitude.toFixed(5)}`
            : 'Click the map or search to pin your property.')}
      </p>
    </div>
  );
}
