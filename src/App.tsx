import { useCallback, useEffect, useRef, useState } from 'react';
import { LngLatBounds, type Map as MapLibreMap } from 'maplibre-gl';
import { MIN_POINTS } from './core/analysis';
import type { WaypointTime } from './core/leg-timeline';
import { decodeScenario, encodeNames, encodeScenario } from './core/share-url';
import { MapView } from './map/MapView';
import { corridorBounds, drawGageLayer, setGageVisible } from './map/gage-layer';
import { clearIsochrone, drawIsochrone, setIsochroneStale } from './map/isochrone-layer';
import {
  animateRoute, clearLegLabels, clearRoutes, clearWaypoints, drawLegLabels, drawRoute, drawWaypoints,
  routeCoordinates, setRouteStale, setWaypointsBusy, type AnimationFrame,
} from './map/route-layer';
import { isOutdated, resultMatchesStops, stopLimitText, useScenario } from './state/scenario';
import { useView } from './state/view';
import { BASEMAP_NAMES, BasemapPicker } from './ui/BasemapPicker';
import { Header } from './ui/Header';
import { GageLegend, LegLabelControl, ZoomControl } from './ui/MapControls';
import { ResultsPanel } from './ui/ResultsPanel';
import { RouteHud } from './ui/RouteHud';
import { RoutePanel } from './ui/RoutePanel';
import { Toast, useToast } from './ui/Toast';
import { WasmExplainer, useExplainer } from './ui/WasmExplainer';
import { useTimeline } from './ui/useTimeline';
import './styles.css';

/** Read a shared scenario from the address bar once, before the first render reads the store. */
const shared = typeof location === 'undefined' ? {} : decodeScenario(location.search, location.hash);
if (Object.keys(shared).length > 0) useScenario.getState().hydrate(shared);
/** Module-level, so StrictMode's second effect pass in development does not queue a second run. */
let sharedRunRequested = false;

/**
 * Padding that keeps a fitted route clear of the cards floating on the map. Each side is capped at a
 * quarter of the map: MapLibre refuses to fit when the padding leaves no room.
 */
function fitPadding(map: MapLibreMap) {
  const { width, height } = map.getContainer().getBoundingClientRect();
  return {
    top: Math.min(90, height / 4),
    bottom: Math.min(195, height / 4),
    left: Math.min(70, width / 4),
    right: Math.min(120, width / 4),
  };
}

export default function App() {
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [geometryPoints, setGeometryPoints] = useState<number | null>(null);
  const [frame, setFrame] = useState<AnimationFrame | null>(null);
  const waypoints = useScenario(state => state.waypoints);
  const mode = useScenario(state => state.mode);
  // The map shows one calculation at a time: the route leaves it in the other two modes and returns
  // with its own.
  const result = useScenario(state => (state.mode === 'route' ? state.result : null));
  const area = useScenario(state => (state.mode === 'isochrone' ? state.isochrone : null));
  const gage = useScenario(state => state.gage);
  const status = useScenario(state => state.status);
  const basemap = useView(state => state.basemap);
  const fit = useView(state => state.fit);
  const legLabels = useView(state => state.legLabels);
  const animate = useView(state => state.animate);
  const replay = useView(state => state.replay);
  const showGage = useView(state => state.showGage);
  const timeline = useTimeline();
  const stale = useScenario(isOutdated);
  const stopsMatch = useScenario(state => state.mode === 'route' && resultMatchesStops(state));
  const fittedShared = useRef(false);
  /** The result and replay whose animation already finished, so a new basemap does not repeat it. */
  const traced = useRef<{ result: unknown; replay: number } | null>(null);

  const addWaypoint = useCallback((point: { lng: number; lat: number }) => {
    const state = useScenario.getState();
    if (!state.addWaypoint(point)) useToast.getState().show(stopLimitText(state.profile), 'error');
  }, []);

  const keepBasemap = useCallback((kept: typeof basemap) => {
    const wanted = useView.getState().basemap;
    useView.getState().setBasemap(kept);
    useToast.getState().show(`Basemap ${BASEMAP_NAMES[wanted]} gagal diunduh. Periksa koneksi internet, lalu coba lagi.`, 'error');
  }, []);

  // ⌘/Ctrl + Enter calculates from anywhere, as the button's own hint says.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.repeat || useExplainer.getState().open) return;
      const { waypoints: stops, status: now, mode: what, run } = useScenario.getState();
      if (stops.length < MIN_POINTS[what] || now === 'routing') return;
      event.preventDefault();
      void run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The address bar always carries the scenario, so a reload or a copied link reopens it.
  useEffect(() => useScenario.subscribe((state, previous) => {
    if (state.waypoints === previous.waypoints && state.profile === previous.profile && state.timeMode === previous.timeMode
      && state.departure === previous.departure && state.plateParity === previous.plateParity && state.options === previous.options) return;
    const options = Object.fromEntries(Object.entries(state.options).filter(([, value]) => typeof value !== 'string')) as Record<string, number | boolean>;
    const query = encodeScenario({ ...state, options });
    history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}${encodeNames(state.waypoints)}`);
  }), []);

  // A shared link with a route in it is calculated straight away; routing does not need the map.
  useEffect(() => {
    if (sharedRunRequested || (shared.waypoints?.length ?? 0) < 2) return;
    sharedRunRequested = true;
    useScenario.getState().requestRun();
  }, []);

  // ...and the map frames its stops as soon as it exists.
  useEffect(() => {
    if (!map || fittedShared.current || !shared.waypoints?.length) return;
    fittedShared.current = true;
    const bounds = new LngLatBounds();
    for (const point of shared.waypoints) bounds.extend([point.lng, point.lat]);
    map.fitBounds(bounds, { padding: fitPadding(map), maxZoom: 14, duration: 0 });
  }, [map]);

  // Waypoint markers track the list; their clocks come from the route on screen, and only while that route still has one leg per gap between the stops being shown.
  useEffect(() => {
    if (!map) return;
    const times: Array<WaypointTime | undefined> = [];
    if (stopsMatch && timeline) timeline.times.forEach((time, index) => { times[timeline.stops[index]] = time; });
    drawWaypoints(map, waypoints, {
      times,
      // The store re-routes after the move when auto-route is on.
      onMove: (index, point) => useScenario.getState().moveWaypoint(index, point),
      onRemove: index => useScenario.getState().removeWaypoint(index),
    });
    setWaypointsBusy(map, useScenario.getState().status === 'routing');
    // No cleanup here: `drawWaypoints` replaces its own markers, and must be able to leave a marker
    // that is being dragged alone. The markers go with the map.
  }, [map, waypoints, stopsMatch, timeline]);

  useEffect(() => () => { if (map) clearWaypoints(map); }, [map]);

  // The area that can be reached, framed when it is new.
  useEffect(() => {
    if (!map || !area) return;
    const box = drawIsochrone(map, area.result.native);
    const view = map.getBounds();
    if (box && !(view.contains([box[0], box[1]]) && view.contains([box[2], box[3]]))) {
      map.fitBounds([[box[0], box[1]], [box[2], box[3]]], { padding: fitPadding(map), maxZoom: 15, duration: 700 });
    }
    return () => clearIsochrone(map);
  }, [map, area]);

  useEffect(() => {
    if (!map) return;
    setRouteStale(map, stale);
    setIsochroneStale(map, stale);
  }, [map, stale, result, area]);

  useEffect(() => {
    if (map) setWaypointsBusy(map, status === 'routing');
  }, [map, status]);

  // Corridors are drawn under the route and recoloured by the constraint: red once a route
  // was requested with them excluded, yellow while the constraint is off or simply not in force.
  useEffect(() => {
    if (!map) return;
    const container = map.getContainer();
    const rings = drawGageLayer(map, Boolean(gage && gage.excludePolygons.length > 0));
    // How many corridor rings the layer holds: the browser acceptance test cannot read a canvas, and
    // a zero here after `map-ready` is the signal that the style was not loaded when this ran.
    container.dataset.gageRings = String(rings);
    container.dataset.gageActive = String(Boolean(gage && gage.excludePolygons.length > 0));
  }, [map, gage]);

  useEffect(() => {
    if (map) setGageVisible(map, showGage);
  }, [map, showGage, gage]);

  useEffect(() => {
    if (!map) return;
    const container = map.getContainer();
    if (!result) {
      clearRoutes(map);
      setGeometryPoints(null);
      container.dataset.routeCoordinates = '';
      return;
    }
    const drawn = drawRoute(map, result);
    setGeometryPoints(drawn);
    // How many coordinates the route layer actually holds: read by the browser acceptance test,
    // which otherwise has no way to see inside a WebGL canvas.
    container.dataset.routeCoordinates = String(drawn);
    // Bring the route into view only when part of it is off screen, so a drag-and-reroute keeps the
    // camera where the user put it.
    const coordinates = routeCoordinates(result);
    const view = map.getBounds();
    if (coordinates.length > 0 && coordinates.some(point => !view.contains(point))) {
      const bounds = new LngLatBounds();
      for (const point of coordinates) bounds.extend(point);
      map.fitBounds(bounds, { padding: fitPadding(map), maxZoom: 15, duration: 700 });
    }
  }, [map, result]);

  // Trace the new route from the first stop to the last; a replay runs it again.
  useEffect(() => {
    if (!animate) traced.current = null;
    if (!map || !result || !animate || (traced.current?.result === result && traced.current.replay === replay)) {
      setFrame(null);
      return;
    }
    let last = 0;
    const stop = animateRoute(map, result, next => {
      // The HUD needs ~10 updates a second, not 60; the map itself is redrawn every frame.
      const now = performance.now();
      if (next.done) traced.current = { result, replay };
      if (next.done || now - last > 90) {
        last = now;
        setFrame(next);
      }
    });
    return stop;
  }, [map, result, animate, replay]);

  useEffect(() => {
    if (!map) return;
    // Labels describe the legs between the listed stops; once a stop moves they would lie about it.
    if (!result || !timeline || !stopsMatch) {
      clearLegLabels(map);
      return;
    }
    drawLegLabels(map, result, timeline, legLabels);
  }, [map, result, timeline, legLabels, stopsMatch]);

  const zoomToGage = useCallback(() => {
    if (!map) return;
    const [west, south, east, north] = corridorBounds();
    map.fitBounds([[west, south], [east, north]], { padding: fitPadding(map), duration: 800 });
    if (!useView.getState().showGage) useView.getState().setShowGage(true);
  }, [map]);

  /** Frame the route on screen, or the stops while there is no route for them. */
  const fitAll = useCallback(() => {
    if (!map) return;
    const state = useScenario.getState();
    const stops = state.waypoints.map((point): [number, number] => [point.lng, point.lat]);
    const points = state.mode === 'route' && state.result && resultMatchesStops(state) ? [...stops, ...routeCoordinates(state.result)] : stops;
    if (points.length === 0) return;
    const bounds = new LngLatBounds();
    for (const point of points) bounds.extend(point);
    map.fitBounds(bounds, { padding: fitPadding(map), maxZoom: 15, duration: 600 });
  }, [map]);

  // An import can put the stops anywhere, so the map goes to them.
  const fitted = useRef(fit);
  useEffect(() => {
    if (!map || fitted.current === fit) return;
    fitted.current = fit;
    fitAll();
  }, [map, fit, fitAll]);

  return (
    <div className="flex min-h-dvh flex-col bg-bg desk:h-dvh desk:overflow-hidden">
      <Header />
      {/* Three columns from 1200px. Below that: map, then the controls as a sheet over it, then the results. */}
      <main className="flex flex-1 flex-col desk:min-h-0 desk:flex-row">
        <RoutePanel />
        <section aria-label="Peta" className="relative isolate h-[380px] shrink-0 bg-map-land max-desk:order-first desk:h-auto desk:min-w-0 desk:flex-1">
          <MapView basemap={basemap} onMapClick={addWaypoint} onReady={setMap} onBasemapFailed={keepBasemap} />
          <div className="pointer-events-none absolute top-3 right-16 left-3 z-10 flex flex-col items-start gap-2.5 desk:top-4 desk:left-4 *:pointer-events-auto">
            {mode === 'route' ? <LegLabelControl /> : null}
            {status !== 'routing' ? <RouteHud frame={frame} /> : null}
          </div>
          <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-2.5 desk:top-4 desk:right-4">
            <ZoomControl onZoomIn={() => map?.zoomIn()} onZoomOut={() => map?.zoomOut()} onFit={fitAll} />
            <BasemapPicker />
          </div>
          {/* Clear of the attribution, which spans a narrow map until the first click folds it. */}
          <div className="absolute bottom-14 left-3 z-10 desk:bottom-10 desk:left-4">
            <GageLegend onZoomToGage={zoomToGage} />
          </div>
        </section>
        <ResultsPanel geometryPoints={geometryPoints} />
      </main>
      <WasmExplainer />
      <Toast />
    </div>
  );
}
