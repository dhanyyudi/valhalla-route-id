import { legFigures } from '../core/leg-timeline';
import { encodeNames, encodeScenario } from '../core/share-url';
import { legColor, routeTrack } from '../map/route-layer';
import { useScenario } from '../state/scenario';

/** The inspector's own URL for the current scenario, as `src/core/share-url.ts` encodes it. */
export function shareUrl(): string {
  const { waypoints, profile, timeMode, departure, plateParity, options } = useScenario.getState();
  const numeric = Object.fromEntries(Object.entries(options).filter(([, value]) => typeof value !== 'string')) as Record<string, number | boolean>;
  const query = encodeScenario({ waypoints, profile, timeMode, departure, plateParity, options: numeric });
  return `${location.origin}${location.pathname}${query ? `?${query}` : ''}${encodeNames(waypoints)}`;
}

/** The route on screen as a FeatureCollection: one LineString per leg, one Point per stop. */
export function routeGeoJson(): string {
  const { result, waypoints } = useScenario.getState();
  if (!result) return '';
  const track = routeTrack(result);
  const legs = legFigures(result);
  return JSON.stringify({
    type: 'FeatureCollection',
    features: [
      ...track.legs.map((leg, index) => ({
        type: 'Feature',
        properties: { leg: index + 1, color: legColor(index), length_km: legs[index]?.lengthKm, time_s: legs[index]?.timeSeconds },
        geometry: { type: 'LineString', coordinates: leg.coordinates },
      })),
      ...waypoints.map((point, index) => ({
        type: 'Feature',
        // Under the names the importer reads, so a saved route can be loaded again as stops.
        properties: { waypoint: index + 1, ...(point.label ? { nama: point.label } : {}), ...(point.stopMinutes ? { berhenti_menit: point.stopMinutes } : {}), ...(point.via ? { jenis: 'via' } : {}) },
        geometry: { type: 'Point', coordinates: [point.lng, point.lat] },
      })),
    ],
  });
}

/** Hand the user a text file, made in the browser. */
export function saveFile(name: string, type: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Not at once: Safari starts reading the blob after the click handler has returned.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
