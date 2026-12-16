import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { PublicProperty } from '@haven-space/contracts/listings';
import { isWithinMalaybalay, MALAYBALAY_MAP_BOUNDS } from '../../src/features/rooms/maps';

type Listener = (...args: unknown[]) => void;

const mockState = {
  clusterFeatures: null as GeoJSON.Feature<GeoJSON.Point>[] | null,
  easeToCalls: [] as Array<{ center: [number, number]; zoom: number }>,
  controlsAdded: 0,
};

vi.mock('mapbox-gl/dist/mapbox-gl.css', () => ({}));

vi.mock('mapbox-gl', () => {
  class FakeLngLatBounds {
    coords: Array<[number, number]> = [];
    extend(coord: [number, number]) {
      this.coords.push(coord);
      return this;
    }
  }

  class FakeMarker {
    private el: HTMLElement;
    private lngLat: [number, number] = [0, 0];
    constructor(options: { element: HTMLElement }) {
      this.el = options.element;
    }
    setLngLat(coord: [number, number]) {
      this.lngLat = coord;
      return this;
    }
    getLngLat() {
      return { lng: this.lngLat[0], lat: this.lngLat[1] };
    }
    getElement() {
      return this.el;
    }
    addTo(map: FakeMap) {
      map.container.appendChild(this.el);
      return this;
    }
    remove() {
      this.el.remove();
      return this;
    }
  }

  class FakePopup {
    private el = document.createElement('div');
    constructor() {
      this.el.className = 'mapboxgl-popup';
    }
    setLngLat() {
      return this;
    }
    setDOMContent(content: HTMLElement) {
      this.el.replaceChildren(content);
      return this;
    }
    addTo(map: FakeMap) {
      map.container.appendChild(this.el);
      return this;
    }
    remove() {
      this.el.remove();
      return this;
    }
  }

  class FakeControl {}

  class FakeMap {
    container: HTMLElement;
    private listeners = new Map<string, Listener[]>();
    private sources = new Map<
      string,
      {
        data: GeoJSON.FeatureCollection<GeoJSON.Point>;
        setData: (next: GeoJSON.FeatureCollection<GeoJSON.Point>) => void;
        getClusterExpansionZoom: (
          clusterId: number,
          cb: (err: Error | null, zoom: number) => void
        ) => void;
      }
    >();

    constructor(options: { container: HTMLElement }) {
      this.container = options.container;
      this.container.classList.add('mapboxgl-map');
      queueMicrotask(() => this.emit('load'));
    }

    on(event: string, listener: Listener) {
      const list = this.listeners.get(event) ?? [];
      list.push(listener);
      this.listeners.set(event, list);
      return this;
    }

    emit(event: string, ...args: unknown[]) {
      for (const listener of this.listeners.get(event) ?? []) listener(...args);
    }

    addControl() {
      mockState.controlsAdded += 1;
      return this;
    }

    addSource(id: string, spec: { data: GeoJSON.FeatureCollection<GeoJSON.Point> }) {
      const entry = {
        data: spec.data,
        setData: (next: GeoJSON.FeatureCollection<GeoJSON.Point>) => {
          entry.data = next;
        },
        getClusterExpansionZoom: (
          _clusterId: number,
          cb: (err: Error | null, zoom: number) => void
        ) => cb(null, 15),
      };
      this.sources.set(id, entry);
      return this;
    }

    getSource(id: string) {
      return this.sources.get(id);
    }

    addLayer() {
      return this;
    }

    querySourceFeatures(id: string) {
      if (mockState.clusterFeatures) return mockState.clusterFeatures;
      return this.sources.get(id)?.data.features ?? [];
    }

    jumpTo() {
      return this;
    }

    fitBounds() {
      return this;
    }

    easeTo(options: { center: [number, number]; zoom: number }) {
      mockState.easeToCalls.push(options);
      return this;
    }

    resize() {
      return this;
    }

    remove() {
      this.sources.clear();
      this.listeners.clear();
    }
  }

  return {
    default: {
      accessToken: '',
      Map: FakeMap,
      Marker: FakeMarker,
      Popup: FakePopup,
      LngLatBounds: FakeLngLatBounds,
      NavigationControl: FakeControl,
      GeolocateControl: FakeControl,
    },
  };
});

import { ListingMap } from '../../src/features/rooms/components/ListingMap';

function property(overrides: Partial<PublicProperty> = {}): PublicProperty {
  return {
    id: 1,
    title: 'Test boarding house',
    address: '12 Rizal Street',
    city: 'Malaybalay',
    price: 750,
    latitude: 8.1575,
    longitude: 125.1278,
    image: '',
    ...overrides,
  } as PublicProperty;
}

beforeEach(() => {
  vi.stubEnv('VITE_MAPBOX_ACCESS_TOKEN', 'pk.test-token');
  mockState.clusterFeatures = null;
  mockState.easeToCalls = [];
  mockState.controlsAdded = 0;
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

test('pins use the latest results when Mapbox finishes loading, select the listing, and open a preview popup', async () => {
  let selected: number | null = null;
  const onSelect = (id: number) => {
    selected = id;
  };
  const { container, rerender } = render(
    <ListingMap properties={[]} activeId={null} onSelect={onSelect} />
  );
  // Results arrive while the effect is still awaiting the dynamic Mapbox import.
  rerender(<ListingMap properties={[property()]} activeId={1} onSelect={onSelect} />);
  await waitFor(() => expect(container.querySelector('[data-listing-pin]')).not.toBeNull(), {
    timeout: 5000,
  });

  const pin = container.querySelector('[data-listing-pin]') as HTMLElement;
  expect(pin.title).toBe('Test boarding house, ₱750 a month');
  expect(pin.textContent).toBe('₱750');
  expect(pin.className).toContain('bg-primary-strong');
  expect(mockState.controlsAdded).toBe(2);

  fireEvent.click(pin);
  expect(selected).toBe(1);
  const popup = container.querySelector('.mapboxgl-popup') as HTMLElement;
  expect(popup).not.toBeNull();
  expect(popup.textContent).toContain('Test boarding house');
  expect(popup.querySelector('a')?.getAttribute('href')).toBe('/rooms/1');

  rerender(
    <ListingMap
      properties={[property({ id: 2, price: 3800 })]}
      activeId={null}
      onSelect={onSelect}
    />
  );
  await waitFor(() =>
    expect(container.querySelector('[data-listing-pin]')?.textContent).toBe('₱3,800')
  );
  expect(container.querySelectorAll('[data-listing-pin]').length).toBe(1);
  expect(container.querySelector('[data-listing-pin]')?.className).toContain('bg-surface');
});

test('cluster pins render count badges and zoom into the cluster on click', async () => {
  mockState.clusterFeatures = [
    {
      type: 'Feature',
      properties: { cluster: true, cluster_id: 42, point_count: 3 },
      geometry: { type: 'Point', coordinates: [125.1278, 8.1575] },
    },
  ];
  const { container } = render(
    <ListingMap
      properties={[property(), property({ id: 2 }), property({ id: 3 })]}
      activeId={null}
      onSelect={() => {}}
    />
  );

  await waitFor(() => expect(container.querySelector('[data-listing-cluster]')).not.toBeNull());
  const cluster = container.querySelector('[data-listing-cluster]') as HTMLElement;
  expect(cluster.textContent).toBe('3');
  fireEvent.click(cluster);
  expect(mockState.easeToCalls).toEqual([{ center: [125.1278, 8.1575], zoom: 15 }]);
});

test('the browse extent includes Malaybalay and excludes out-of-city coordinates', () => {
  expect(isWithinMalaybalay(8.1575, 125.1278)).toBe(true);
  expect(isWithinMalaybalay(14.6096, 120.9895)).toBe(false);
  expect(isWithinMalaybalay(8.1575, 124.8)).toBe(false);
  expect(isWithinMalaybalay(8.5, 125.1278)).toBe(false);
  expect(isWithinMalaybalay(Number.NaN, 125.1278)).toBe(false);
  expect(isWithinMalaybalay(...MALAYBALAY_MAP_BOUNDS[0])).toBe(true);
});

test('listings outside Malaybalay also render map pins', async () => {
  const { container, getByText } = render(
    <ListingMap
      properties={[property(), property({ id: 2, latitude: 14.6096, longitude: 120.9895 })]}
      activeId={null}
      onSelect={() => {}}
    />
  );
  await waitFor(() => expect(container.querySelectorAll('[data-listing-pin]').length).toBe(2), {
    timeout: 5000,
  });
  expect(getByText('Listings map')).toBeDefined();
});

test('listings without valid map coordinates do not receive invented pins', async () => {
  const { container, getByText } = render(
    <ListingMap
      properties={[
        property({ latitude: null }),
        property({ id: 2, latitude: Number.NaN }),
        property({ id: 3, longitude: 181 }),
      ]}
      activeId={null}
      onSelect={() => {}}
    />
  );
  await waitFor(() => expect(container.querySelector('.mapboxgl-map')).not.toBeNull());
  expect(container.querySelectorAll('[data-listing-pin]').length).toBe(0);
  expect(getByText('No listings on this page have map pins.')).toBeDefined();
});

test('shows a fallback notice when VITE_MAPBOX_ACCESS_TOKEN is missing', () => {
  vi.stubEnv('VITE_MAPBOX_ACCESS_TOKEN', '');
  const { getByText } = render(
    <ListingMap properties={[property()]} activeId={null} onSelect={() => {}} />
  );
  expect(getByText(/VITE_MAPBOX_ACCESS_TOKEN/)).toBeDefined();
});
