import { readdirSync } from 'node:fs';
import { join } from 'node:path';

export const SRC_DIR = join(import.meta.dirname, '../..', 'src');

/** Every `.ts`/`.tsx` file under `src`, so a regression can't hide in an unread file. */
export function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry.name)) found.push(full);
  }
  return found;
}

// Regression: the map pages used to hardcode their own nationwide search
// (`?q=boarding+house+Philippines`), so none of them showed a meaningful location and the
// strings drifted apart. The locale now lives in one module (spec `auth-hero-map-locale`).
// `routes/boarder/maps.tsx` was removed by spec `find-a-room-map-modal` (D19) — boarders reach the
// map through the `/find-a-room` dialog instead. `routes/public-maps.tsx` was removed by spec
// `hero-map-modal` — the home hero opens the same view-only map as a dialog.
export const MAP_ROUTES = ['routes/maps.tsx', 'routes/landlord/maps.tsx'];

/** Every surface that shows a map, for the "no coordinates leave the device" scan below. */
export const MAP_SURFACE_FILES = [
  ...MAP_ROUTES,
  // Hosts the view-only dialog, so it is a map surface even though it renders no frame itself.
  'features/rooms/components/Hero.tsx',
  'features/rooms/components/MapEmbed.tsx',
  'features/rooms/components/MapLocationControl.tsx',
  'features/rooms/components/MapModal.tsx',
  'features/rooms/components/RoomDetailView.tsx',
];
