import type { IsochroneRequest, MatrixRequest } from 'valhalla-browser';
import type { Profile, Waypoint } from './request-builder';

/**
 * The two calculations next to a route: times between every pair of stops, and the area that can be
 * reached from one stop. Requests out, native's answers in; no store and no map.
 *
 * Neither request carries a time or ganjil-genap rings. The dataset sets
 * `max_timedep_distance_matrix` to 0, so native would ignore a time for a matrix, and the panel says
 * that both tools leave ganjil-genap out.
 */

/** What the panel calculates. */
export type Mode = 'route' | 'matrix' | 'isochrone';

/** Fewest stops each calculation accepts. */
export const MIN_POINTS: Record<Mode, number> = { route: 2, matrix: 2, isochrone: 1 };

/** Contours the panel offers, in minutes. The dataset accepts at most four per request. */
export const CONTOUR_MINUTES = [5, 10, 15, 30] as const;

type Options = Record<string, number | boolean | string>;

const costing = (profile: Profile, options: Options) => ({
  costing: profile,
  ...(Object.keys(options).length > 0 ? { costing_options: { [profile]: { ...options } } } : {}),
});

export function buildMatrixRequest(waypoints: ReadonlyArray<Waypoint>, profile: Profile, options: Options): MatrixRequest {
  const points = waypoints.map(point => ({ lat: point.lat, lon: point.lng }));
  return { sources: points, targets: points.map(point => ({ ...point })), ...costing(profile, options) };
}

export function buildIsochroneRequest(center: Waypoint, minutes: ReadonlyArray<number>, profile: Profile, options: Options): IsochroneRequest {
  return {
    locations: [{ lat: center.lat, lon: center.lng }],
    ...costing(profile, options),
    contours: [...minutes].sort((a, b) => a - b).map(time => ({ time })),
    polygons: true,
  };
}

/** One pair of a matrix; null when no road connects the two stops. */
export type MatrixCell = { seconds: number; km: number } | null;

/** Reads `sources_to_targets` into rows of cells. */
export function matrixCells(native: unknown): MatrixCell[][] {
  const rows = (native as { sources_to_targets?: unknown } | null)?.sources_to_targets;
  if (!Array.isArray(rows)) return [];
  return rows.map(row => (Array.isArray(row) ? row : []).map((cell: { time?: unknown; distance?: unknown } | null) =>
    (typeof cell?.time === 'number' && typeof cell.distance === 'number' ? { seconds: cell.time, km: cell.distance } : null)));
}

/** The matrix as CSV, one line per pair, in the same columns the importer reads names from. */
export function matrixCsv(cells: MatrixCell[][], names: string[]): string {
  const quote = (text: string) => (/[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  const lines = cells.flatMap((row, from) => row.flatMap((cell, to) => (from === to ? [] : [
    [quote(names[from]), quote(names[to]), cell ? (cell.seconds / 60).toFixed(1) : '', cell ? cell.km.toFixed(3) : ''].join(','),
  ])));
  return `${['dari,ke,menit,km', ...lines].join('\n')}\n`;
}

/** One contour: everything reachable within `minutes`, with its area. */
export interface IsochroneBand { minutes: number; areaKm2: number }

type Ring = Array<[number, number]>;

/** Area of a ring on the sphere, in km²; the sign follows its direction. */
function ringArea(ring: Ring): number {
  const rad = Math.PI / 180;
  let sum = 0;
  for (let index = 0; index < ring.length; index++) {
    const [lng1, lat1] = ring[index];
    const [lng2, lat2] = ring[(index + 1) % ring.length];
    sum += (lng2 - lng1) * rad * (2 + Math.sin(lat1 * rad) + Math.sin(lat2 * rad));
  }
  return (sum * 6371.0088 ** 2) / 2;
}

const polygonArea = ([outer, ...holes]: Ring[]) => Math.abs(ringArea(outer ?? [])) - holes.reduce((sum, hole) => sum + Math.abs(ringArea(hole)), 0);

/** The contours of an isochrone answer, smallest first. */
export function isochroneBands(native: unknown): IsochroneBand[] {
  const features = (native as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const areas = new Map<number, number>();
  for (const feature of features as Array<{ properties?: { contour?: unknown }; geometry?: { type?: string; coordinates?: unknown } }>) {
    const minutes = Number(feature.properties?.contour);
    const polygons = feature.geometry?.type === 'Polygon' ? [feature.geometry.coordinates as Ring[]]
      : feature.geometry?.type === 'MultiPolygon' ? feature.geometry.coordinates as Ring[][] : [];
    if (!Number.isFinite(minutes) || polygons.length === 0) continue;
    areas.set(minutes, (areas.get(minutes) ?? 0) + polygons.reduce((sum, polygon) => sum + polygonArea(polygon), 0));
  }
  return [...areas].map(([minutes, areaKm2]) => ({ minutes, areaKm2 })).sort((a, b) => a.minutes - b.minutes);
}

/**
 * The visiting order an optimized trip chose, as indexes into the stops that were sent.
 * @returns Null when the answer does not name every stop exactly once.
 */
export function optimizedOrder(native: unknown, count: number): number[] | null {
  const locations = (native as { trip?: { locations?: unknown } } | null)?.trip?.locations;
  if (!Array.isArray(locations) || locations.length !== count) return null;
  const order = locations.map((location: { original_index?: unknown }) => Number(location.original_index));
  return new Set(order).size === count && order.every(index => Number.isInteger(index) && index >= 0 && index < count) ? order : null;
}
