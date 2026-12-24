import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, ScaleControl, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
// MapLibre builds its parser worker URL itself, from a *computed* file name
// (`./maplibre-gl-worker.mjs` next to `import.meta.url`), which no bundler can rewrite. In this
// build that resolved to /assets/maplibre-gl-worker.mjs, the Worker's SPA fallback answered it
// with index.html, and the map never fired `load` at all. Asking Vite to bundle the worker's own
// module graph and hand back its URL is the supported fix.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Basemap } from '../state/view';

/** OpenFreeMap's styles. Its glyph server only has Noto Sans, which `gage-layer.ts` uses. */
const styleUrl = (basemap: Basemap) => `https://tiles.openfreemap.org/styles/${basemap}`;
/** The dataset's coverage. Bounds, not a centre and zoom, so a phone also opens on all of Indonesia. */
const INDONESIA: [number, number, number, number] = [94.97, -11.01, 141.03, 6.08];

setWorkerUrl(maplibreWorkerUrl);

export interface MapViewProps {
  basemap: Basemap;
  onMapClick?: (lngLat: { lng: number; lat: number }) => void;
  /**
   * Called with the map after its style has loaded, and with null when a new basemap is about to
   * replace that style together with everything drawn on it.
   *
   * A layer can only be added to a loaded style, so this — not "the map exists" — is the signal for
   * every overlay the app draws, including the ganjil-genap corridors.
   */
  onReady?: (map: MapLibreMap | null) => void;
  /** Called when a basemap could not be downloaded; the map keeps the one it had. */
  onBasemapFailed?: (kept: Basemap) => void;
}

export function MapView({ basemap, onMapClick, onReady, onBasemapFailed }: MapViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const clickHandler = useRef(onMapClick);
  const readyHandler = useRef(onReady);
  clickHandler.current = onMapClick;
  readyHandler.current = onReady;
  const failedHandler = useRef(onBasemapFailed);
  failedHandler.current = onBasemapFailed;
  /** The basemap the map shows, which is not the chosen one while that is still downloading. */
  const shown = useRef(basemap);
  const [loaded, setLoaded] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!container.current || map.current) return;
    let instance: MapLibreMap;
    try {
      instance = new MapLibreMap({
        container: container.current,
        style: styleUrl(shown.current),
        bounds: INDONESIA,
        fitBoundsOptions: { padding: 12 },
        attributionControl: { compact: true },
      });
    } catch (error) {
      // Without WebGL2 MapLibre throws from its constructor; left uncaught, that unmounted the whole
      // app and left a blank page. The panel, the log and routing itself do not need the map.
      setFailure(error instanceof Error ? error.message : String(error));
      return;
    }
    instance.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-right');
    instance.on('click', event => {
      // A click on a waypoint marker, a leg label or a popup belongs to that element; without this
      // guard, releasing a dragged marker also dropped a new waypoint underneath it.
      const target = event.originalEvent.target as HTMLElement | null;
      if (target?.closest?.('.maplibregl-marker, .maplibregl-popup')) return;
      clickHandler.current?.({ lng: event.lngLat.lng, lat: event.lngLat.lat });
    });
    // Right-click is "remove this waypoint" on a marker; the browser menu would cover it.
    instance.getCanvasContainer().addEventListener('contextmenu', event => event.preventDefault());
    instance.on('load', () => {
      // The acceptance test waits for this instead of guessing how long a basemap takes.
      instance.getContainer().dataset.mapReady = 'true';
      readyHandler.current?.(instance);
      setLoaded(true);
    });
    map.current = instance;
    return () => { instance.remove(); map.current = null; setLoaded(false); };
  }, []);

  // The style is downloaded before the old one is dropped, so a failed download changes nothing.
  useEffect(() => {
    const instance = map.current;
    if (!instance || !loaded || shown.current === basemap) return;
    const download = new AbortController();
    void (async () => {
      let style: StyleSpecification;
      try {
        const response = await fetch(styleUrl(basemap), { signal: download.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        style = await response.json() as StyleSpecification;
      } catch {
        if (!download.signal.aborted) failedHandler.current?.(shown.current);
        return;
      }
      if (download.signal.aborted) return;
      shown.current = basemap;
      readyHandler.current?.(null);
      instance.once('style.load', () => readyHandler.current?.(instance));
      instance.setStyle(style, { diff: false });
    })();
    return () => download.abort();
  }, [basemap, loaded]);

  // Sized with width/height rather than `absolute inset-0`: MapLibre's own stylesheet sets
  // `position: relative` on `.maplibregl-map`, and because it is unlayered CSS it beats Tailwind's
  // layered `absolute` utility. With `inset-0` and no height the container stayed 0 px tall, the
  // canvas never got a size, and the map never fired `load`.
  return (
    <div ref={container} data-testid="map" className="h-full w-full">
      {failure ? (
        <div data-testid="map-error" role="alert" className="card absolute top-1/2 left-1/2 z-10 flex w-[min(26rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-1.5 p-4 text-[14px] leading-5">
          <p className="font-bold">Peta tidak dapat ditampilkan di browser ini.</p>
          <p>Rute tetap bisa dihitung. Tambahkan titiknya lewat kolom koordinat.</p>
          <p className="font-mono text-[11px] leading-4 break-words text-text-muted">{failure}</p>
        </div>
      ) : null}
    </div>
  );
}
