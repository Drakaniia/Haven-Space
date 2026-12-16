import { useEffect, useRef, useState } from 'react';
import type * as GeoJSON from 'geojson';
import type { GeoJSONSource, Map as MapboxMap, Marker, Popup } from 'mapbox-gl';

import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  getMapboxAccessToken,
  getMapboxStyle,
} from '../maps';
import type { PublicProperty } from '@haven-space/contracts/listings';
import { pesos } from './ListingCard';

/**
 * The browse map beside the Find a Room results: Mapbox GL JS with clustered GeoJSON sources,
 * customizable HTML price pins, navigation/geolocate controls, and click preview popups.
 *
 * Mapbox GL touches `window` and WebGL at runtime, so it loads in an effect, never during SSR.
 */

const SOURCE_ID = 'listings';
const DRIVER_LAYER_ID = 'listings-cluster-driver';

// Literal class strings so Tailwind picks them up from this file.
const PIN_BASE =
  'relative block w-max whitespace-nowrap rounded-lg border px-2.5 py-1 font-sans text-[0.8125rem] font-semibold tabular-nums shadow-card transition-colors duration-150 cursor-pointer';
const PIN_IDLE = 'border-border-strong bg-surface text-ink hover:border-primary-strong';
const PIN_ACTIVE = 'border-primary-strong bg-primary-strong text-white';
const TAIL_BASE =
  'pointer-events-none absolute left-1/2 top-full h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 border-b border-r';
const CLUSTER_BASE =
  'flex h-9 min-w-9 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-primary-strong px-2.5 font-sans text-xs font-semibold tabular-nums text-white shadow-card transition-transform duration-150 hover:scale-105';

type Pinned = PublicProperty & { latitude: number; longitude: number };

interface MarkerEntry {
  marker: Marker;
  kind: 'pin' | 'cluster';
  id: number;
  price?: number;
  active?: boolean;
  count?: number;
}

function hasPin(property: PublicProperty): property is Pinned {
  return (
    typeof property.latitude === 'number' &&
    typeof property.longitude === 'number' &&
    Number.isFinite(property.latitude) &&
    Number.isFinite(property.longitude) &&
    property.latitude >= -90 &&
    property.latitude <= 90 &&
    property.longitude >= -180 &&
    property.longitude <= 180
  );
}

function toFeatureCollection(pinned: Pinned[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: pinned.map(property => ({
      type: 'Feature',
      id: property.id,
      properties: { id: property.id, price: property.price },
      geometry: { type: 'Point', coordinates: [property.longitude, property.latitude] },
    })),
  };
}

function stylePinButton(button: HTMLButtonElement, price: number, active: boolean) {
  const tone = active ? PIN_ACTIVE : PIN_IDLE;
  button.className = `${PIN_BASE} ${tone}`;
  button.textContent = pesos(price);

  const tail = document.createElement('span');
  tail.className = `${TAIL_BASE} ${tone}`;
  tail.setAttribute('aria-hidden', 'true');
  button.appendChild(tail);
}

function createPinElement(property: Pinned, active: boolean, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.listingPin = String(property.id);
  const label = `${property.title}, ${pesos(property.price)} a month`;
  button.title = label;
  button.setAttribute('aria-label', label);
  stylePinButton(button, property.price, active);
  button.addEventListener('click', event => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

function createClusterElement(count: number, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.listingCluster = String(count);
  button.className = CLUSTER_BASE;
  button.textContent = String(count);
  button.title = `${count} listings in this area`;
  button.setAttribute('aria-label', `${count} listings in this area. Click to zoom in.`);
  button.addEventListener('click', event => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

function buildPopupContent(property: Pinned, detailTo: string): HTMLElement {
  const card = document.createElement('div');
  card.className = 'w-56 overflow-hidden font-sans text-ink';

  if (property.image) {
    const img = document.createElement('img');
    img.src = property.image;
    img.alt = property.title;
    img.className = 'mb-2 h-28 w-full rounded-lg object-cover';
    card.appendChild(img);
  }

  const title = document.createElement('p');
  title.className = 'truncate text-sm font-semibold text-ink';
  title.textContent = property.title;
  card.appendChild(title);

  const locationText = [property.address, property.city].filter(Boolean).join(', ');
  if (locationText) {
    const location = document.createElement('p');
    location.className = 'mt-0.5 truncate text-xs text-gray-ink';
    location.textContent = locationText;
    card.appendChild(location);
  }

  const footer = document.createElement('div');
  footer.className = 'mt-2 flex items-center justify-between gap-2';

  const price = document.createElement('span');
  price.className = 'text-sm font-semibold tabular-nums text-primary-strong';
  price.textContent = `${pesos(property.price)}/mo`;
  footer.appendChild(price);

  const link = document.createElement('a');
  link.href = detailTo.replace('$id', String(property.id));
  link.className = 'text-xs font-semibold text-primary-strong underline-offset-2 hover:underline';
  link.textContent = 'View listing';
  footer.appendChild(link);

  card.appendChild(footer);
  return card;
}

export function ListingMap({
  properties,
  activeId,
  onSelect,
  detailTo = '/rooms/$id',
  className = '',
}: {
  properties: PublicProperty[];
  activeId: number | null;
  onSelect: (id: number) => void;
  detailTo?: string;
  className?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapboxMap | null>(null);
  const mapbox = useRef<typeof import('mapbox-gl').default | null>(null);
  const markers = useRef(new Map<string, MarkerEntry>());
  const popup = useRef<Popup | null>(null);
  const [ready, setReady] = useState(false);

  const accessToken = getMapboxAccessToken();
  const pinned = properties.filter(hasPin);
  const pinKey = pinned.map(p => `${p.id}:${p.latitude}:${p.longitude}:${p.price}`).join('|');

  // Read from refs so the map is built once and event handlers never go stale.
  const latest = useRef({ onSelect, activeId, detailTo, pinned });
  latest.current = { onSelect, activeId, detailTo, pinned };

  function openPopup(property: Pinned) {
    const mb = mapbox.current;
    const instance = map.current;
    if (!mb || !instance) return;

    popup.current?.remove();
    popup.current = new mb.Popup({ offset: 18, closeButton: true, maxWidth: '260px' })
      .setLngLat([property.longitude, property.latitude])
      .setDOMContent(buildPopupContent(property, latest.current.detailTo))
      .addTo(instance);
  }

  function syncMarkers() {
    const mb = mapbox.current;
    const instance = map.current;
    if (!mb || !instance || !instance.getSource(SOURCE_ID)) return;

    const byId = new Map(latest.current.pinned.map(p => [p.id, p]));
    const features = instance.querySourceFeatures(SOURCE_ID);
    const seen = new Set<string>();

    for (const feature of features) {
      if (feature.geometry.type !== 'Point') continue;
      const coords = feature.geometry.coordinates as [number, number];
      const props = feature.properties ?? {};

      if (props.cluster) {
        const clusterId = Number(props.cluster_id);
        const count = Number(props.point_count);
        const key = `cluster:${clusterId}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const existing = markers.current.get(key);
        if (existing) {
          existing.marker.setLngLat(coords);
          if (existing.count !== count) {
            const el = existing.marker.getElement();
            el.textContent = String(count);
            el.dataset.listingCluster = String(count);
            existing.count = count;
          }
          continue;
        }

        const el = createClusterElement(count, () => {
          const source = instance.getSource(SOURCE_ID) as GeoJSONSource | undefined;
          source?.getClusterExpansionZoom(clusterId, (err, zoom) => {
            if (err || zoom == null) return;
            instance.easeTo({ center: coords, zoom });
          });
        });
        const marker = new mb.Marker({ element: el, anchor: 'center' })
          .setLngLat(coords)
          .addTo(instance);
        markers.current.set(key, { marker, kind: 'cluster', id: clusterId, count });
        continue;
      }

      const id = Number(props.id);
      const property = byId.get(id);
      if (!property) continue;

      const key = `pin:${id}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const active = id === latest.current.activeId;
      const existing = markers.current.get(key);
      if (existing) {
        existing.marker.setLngLat(coords);
        if (existing.active !== active || existing.price !== property.price) {
          const el = existing.marker.getElement() as HTMLButtonElement;
          stylePinButton(el, property.price, active);
          el.style.zIndex = active ? '1000' : '';
          existing.active = active;
          existing.price = property.price;
        }
        continue;
      }

      const el = createPinElement(property, active, () => {
        latest.current.onSelect(property.id);
        openPopup(property);
      });
      if (active) el.style.zIndex = '1000';
      const marker = new mb.Marker({ element: el, anchor: 'bottom', offset: [0, -6] })
        .setLngLat(coords)
        .addTo(instance);
      markers.current.set(key, {
        marker,
        kind: 'pin',
        id,
        price: property.price,
        active,
      });
    }

    for (const [key, entry] of markers.current) {
      if (!seen.has(key)) {
        entry.marker.remove();
        markers.current.delete(key);
      }
    }
  }

  function updateDataAndView() {
    const mb = mapbox.current;
    const instance = map.current;
    if (!mb || !instance) return;

    const source = instance.getSource(SOURCE_ID) as GeoJSONSource | undefined;
    if (!source) return;

    const list = latest.current.pinned;
    source.setData(toFeatureCollection(list));

    if (list.length === 1) {
      instance.jumpTo({ center: [list[0].longitude, list[0].latitude], zoom: 16 });
    } else if (list.length > 1) {
      const bounds = new mb.LngLatBounds();
      for (const p of list) bounds.extend([p.longitude, p.latitude]);
      instance.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 0 });
    } else {
      instance.jumpTo({
        center: [DEFAULT_MAP_CENTER.longitude, DEFAULT_MAP_CENTER.latitude],
        zoom: DEFAULT_MAP_ZOOM,
      });
    }

    syncMarkers();
  }

  // Build the map once.
  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;

    void (async () => {
      const mb = (await import('mapbox-gl')).default;
      await import('mapbox-gl/dist/mapbox-gl.css');
      if (cancelled || !container.current || map.current) return;

      mb.accessToken = accessToken;
      const instance = new mb.Map({
        container: container.current,
        style: getMapboxStyle(),
        center: [DEFAULT_MAP_CENTER.longitude, DEFAULT_MAP_CENTER.latitude],
        zoom: DEFAULT_MAP_ZOOM,
        minZoom: 2,
        scrollZoom: false,
      });

      instance.addControl(new mb.NavigationControl({ showCompass: true }), 'top-right');
      instance.addControl(
        new mb.GeolocateControl({
          positionOptions: { enableHighAccuracy: true },
          trackUserLocation: false,
          showUserHeading: false,
        }),
        'top-right'
      );

      mapbox.current = mb;
      map.current = instance;

      instance.on('load', () => {
        if (cancelled) return;
        instance.addSource(SOURCE_ID, {
          type: 'geojson',
          data: toFeatureCollection(latest.current.pinned),
          cluster: true,
          clusterMaxZoom: 14,
          clusterRadius: 50,
        });
        // Invisible driver layer so Mapbox tiles and clusters the source for `querySourceFeatures`.
        instance.addLayer({
          id: DRIVER_LAYER_ID,
          type: 'circle',
          source: SOURCE_ID,
          paint: { 'circle-opacity': 0, 'circle-radius': 0 },
        });

        instance.on('render', syncMarkers);
        instance.on('moveend', syncMarkers);
        // Draw from the latest render, not the props captured before Mapbox finished loading.
        setReady(true);
      });
    })();

    return () => {
      cancelled = true;
      popup.current?.remove();
      popup.current = null;
      for (const entry of markers.current.values()) entry.marker.remove();
      markers.current.clear();
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  // Redraw when the listings on the page change.
  useEffect(() => {
    if (!ready) return;
    popup.current?.remove();
    popup.current = null;
    updateDataAndView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pinKey]);

  useEffect(() => {
    if (!ready || !container.current) return;
    const observer = new ResizeObserver(() => {
      map.current?.resize();
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [ready]);

  // Restyle pins when the highlighted listing changes, without moving the map.
  useEffect(() => {
    if (!ready) return;
    for (const entry of markers.current.values()) {
      if (entry.kind !== 'pin' || entry.price == null) continue;
      const active = entry.id === activeId;
      if (entry.active === active) continue;
      const el = entry.marker.getElement() as HTMLButtonElement;
      stylePinButton(el, entry.price, active);
      el.style.zIndex = active ? '1000' : '';
      entry.active = active;
    }
  }, [activeId, ready, pinKey]);

  return (
    <div
      className={`relative isolate z-0 overflow-hidden rounded-2xl border border-border bg-subtle shadow-card ${className}`}
    >
      {accessToken ? (
        <div
          ref={container}
          role="region"
          aria-label="Map of listings"
          className="h-full w-full"
        />
      ) : (
        <div
          role="region"
          aria-label="Map of listings"
          className="flex h-full w-full items-center justify-center p-6 text-center text-sm text-gray-ink"
        >
          Map unavailable: set <code className="mx-1 font-mono">VITE_MAPBOX_ACCESS_TOKEN</code> to
          enable Mapbox.
        </div>
      )}
      <p className="pointer-events-none absolute left-3 top-3 z-[500] rounded-lg bg-surface/95 px-2.5 py-1 text-xs font-medium text-primary-dark shadow-card">
        Listings map
      </p>
      {pinned.length < properties.length ? (
        <p className="pointer-events-none absolute bottom-3 left-3 z-[500] rounded-lg bg-surface/95 px-2.5 py-1 text-xs text-gray-ink shadow-card">
          {pinned.length === 0
            ? 'No listings on this page have map pins.'
            : `${properties.length - pinned.length} listing${
                properties.length - pinned.length === 1 ? '' : 's'
              } without a map pin`}
        </p>
      ) : null}
    </div>
  );
}
