import type { Map as MapLibreMap } from 'maplibre-gl';

/** The area an isochrone covers: one tinted polygon per contour, under the names of the basemap. */

const SOURCE = 'isochrone';
const FILL = 'isochrone-fill';
const EDGE = 'isochrone-edge';

/** From the shortest time to the longest: the route's coral, lighter as the area gets larger. */
const BAND_COLORS = ['#B8431B', '#E8825F', '#F2AD8C', '#F2DE9B'] as const;

/** Colour of the `index`-th contour, counted from the shortest time. */
export const bandColor = (index: number): string => BAND_COLORS[Math.min(index, BAND_COLORS.length - 1)];

type Position = [number, number];
interface Feature { type: 'Feature'; properties?: { contour?: unknown }; geometry: { type: string; coordinates: unknown } }

/**
 * Draw the contours of an isochrone answer, replacing the ones before.
 * @param map - Loaded MapLibre map.
 * @param native - Native isochrone response, a FeatureCollection of polygons.
 * @returns `[west, south, east, north]` around the largest contour, or null when there is none.
 */
export function drawIsochrone(map: MapLibreMap, native: unknown): [number, number, number, number] | null {
  const features = ((native as { features?: Feature[] } | null)?.features ?? []).filter(feature => /Polygon$/.test(feature.geometry?.type));
  const minutes = [...new Set(features.map(feature => Number(feature.properties?.contour)))].sort((a, b) => a - b);
  const data = {
    type: 'FeatureCollection' as const,
    // The largest first, so a smaller area is painted over it.
    features: [...features]
      .sort((a, b) => Number(b.properties?.contour) - Number(a.properties?.contour))
      .map(feature => ({ ...feature, properties: { color: bandColor(minutes.indexOf(Number(feature.properties?.contour))) } })),
  };
  const existing = map.getSource(SOURCE) as { setData(data: unknown): void } | undefined;
  if (existing) existing.setData(data);
  else {
    map.addSource(SOURCE, { type: 'geojson', data: data as never });
    const names = map.getStyle().layers.find(layer => layer.type === 'symbol')?.id;
    map.addLayer({ id: FILL, type: 'fill', source: SOURCE, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.42 } }, names);
    map.addLayer({ id: EDGE, type: 'line', source: SOURCE, layout: { 'line-join': 'round' }, paint: { 'line-color': '#1C1C1E', 'line-width': 1.5 } }, names);
  }

  let box: [number, number, number, number] | null = null;
  const visit = (coordinates: unknown): void => {
    if (!Array.isArray(coordinates)) return;
    if (typeof coordinates[0] !== 'number') { coordinates.forEach(visit); return; }
    const [lng, lat] = coordinates as Position;
    box = box ? [Math.min(box[0], lng), Math.min(box[1], lat), Math.max(box[2], lng), Math.max(box[3], lat)] : [lng, lat, lng, lat];
  };
  for (const feature of features) visit(feature.geometry.coordinates);
  return box;
}

/** Fade an area that no longer answers the controls. */
export function setIsochroneStale(map: MapLibreMap, stale: boolean): void {
  if (map.getLayer(FILL)) map.setPaintProperty(FILL, 'fill-opacity', stale ? 0.15 : 0.42);
  if (map.getLayer(EDGE)) map.setPaintProperty(EDGE, 'line-opacity', stale ? 0.35 : 1);
}

export function clearIsochrone(map: MapLibreMap): void {
  for (const layer of [EDGE, FILL]) if (map.getLayer(layer)) map.removeLayer(layer);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}
