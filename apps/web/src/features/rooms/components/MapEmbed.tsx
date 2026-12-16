import { useEffect, useRef } from 'react';
import type { Map as MapboxMap, Marker } from 'mapbox-gl';

import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  MAP_LOCATION_QUERY,
  USER_LOCATION_MAP_ZOOM,
  getMapboxAccessToken,
  getMapboxStyle,
} from '../maps';

function createPinElement(): HTMLElement {
  const pin = document.createElement('span');
  pin.className =
    'block h-5 w-5 rounded-full border-[3px] border-white bg-primary-strong shadow-md';
  return pin;
}

/**
 * The shared Mapbox GL JS map frame used across `/maps`, `/landlord/maps`, `MapModal`, and
 * listing details. Defaults to `DEFAULT_MAP_CENTER` (`Malaybalay, Bukidnon`) when no
 * `coordinates` are passed.
 *
 * Mapbox GL touches `window` and WebGL at runtime, so it loads in an effect, never during SSR.
 */
export function MapEmbed({
  title,
  heightClass,
  coordinates,
  zoom,
}: {
  title: string;
  heightClass: string;
  coordinates?: { latitude: number; longitude: number };
  zoom?: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapboxMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const accessToken = getMapboxAccessToken();

  const targetLat = coordinates?.latitude ?? DEFAULT_MAP_CENTER.latitude;
  const targetLng = coordinates?.longitude ?? DEFAULT_MAP_CENTER.longitude;
  const targetZoom = zoom ?? (coordinates ? USER_LOCATION_MAP_ZOOM : DEFAULT_MAP_ZOOM);

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;

    void (async () => {
      const mapboxgl = (await import('mapbox-gl')).default;
      await import('mapbox-gl/dist/mapbox-gl.css');
      if (cancelled || !container.current || map.current) return;

      mapboxgl.accessToken = accessToken;
      const instance = new mapboxgl.Map({
        container: container.current,
        style: getMapboxStyle(),
        center: [targetLng, targetLat],
        zoom: targetZoom,
        scrollZoom: false,
      });

      instance.addControl(new mapboxgl.NavigationControl({ showCompass: true }), 'top-right');

      marker.current = new mapboxgl.Marker({ element: createPinElement(), anchor: 'bottom' })
        .setLngLat([targetLng, targetLat])
        .addTo(instance);

      map.current = instance;
      window.setTimeout(() => instance.resize(), 0);
    })();

    return () => {
      cancelled = true;
      marker.current?.remove();
      marker.current = null;
      map.current?.remove();
      map.current = null;
    };
    // Built once per mount; coordinate/zoom updates fly cleanly below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  useEffect(() => {
    if (!map.current) return;
    marker.current?.setLngLat([targetLng, targetLat]);
    map.current.flyTo({ center: [targetLng, targetLat], zoom: targetZoom });
  }, [targetLat, targetLng, targetZoom]);

  useEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver(() => {
      map.current?.resize();
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [accessToken]);

  if (!accessToken) {
    return (
      <div
        role="region"
        aria-label={title}
        className={`flex w-full items-center justify-center rounded-lg bg-subtle p-6 text-center text-sm text-gray-ink shadow-card ${heightClass}`}
      >
        Map unavailable: set <code className="mx-1 font-mono">VITE_MAPBOX_ACCESS_TOKEN</code> to
        enable Mapbox.
      </div>
    );
  }

  return (
    <div
      ref={container}
      role="region"
      aria-label={title}
      className={`w-full overflow-hidden rounded-lg bg-subtle shadow-card ${heightClass}`}
    />
  );
}

/** Subtitle naming the pinned location, for pages without richer copy. */
export function mapSubtitle(): string {
  return `Browse boarding houses around ${MAP_LOCATION_QUERY}.`;
}

/**
 * The one shared subtitle while the map follows the user (spec D8/R9).
 *
 * Deliberately names no place: the app has no reverse geocoding (spec D3), so it cannot honestly
 * say *which* city it is showing.
 */
export const LOCATION_SUBTITLE = 'Showing boarding houses around your location.';
