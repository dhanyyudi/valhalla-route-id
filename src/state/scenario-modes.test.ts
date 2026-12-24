import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RouteResult } from 'valhalla-browser';

/** The engine, replaced by answers this file chooses; the store reads its URL when it is imported. */
const engine = vi.hoisted(() => {
  vi.stubEnv('VITE_MANIFEST_URL', 'https://example.test/manifest.json');
  return { route: vi.fn(), matrix: vi.fn(), isochrone: vi.fn(), optimizedRoute: vi.fn(), cancel: vi.fn(), startup: vi.fn(async () => undefined) };
});
vi.mock('../router/client', () => ({ createRouteClient: () => engine, installLastRequestHook: () => undefined }));
vi.mock('maplibre-gl', () => ({ Marker: class {}, Popup: class {} }));

import { isOutdated, shownResult, useScenario } from './scenario';
import { useView } from './view';

const stop = (lng: number, label?: string) => ({ lat: -6.2, lng, ...(label ? { label } : {}) });
const [A, B, C, D] = [stop(106.80, 'A'), stop(106.81, 'B'), stop(106.82, 'C'), stop(106.83, 'D')];

const diagnostics = {
  routeMs: 10, hostRouteMs: 12, decodedCacheHits: 0,
  loader: { tileDownloads: 0, requests: 0, bytes: 0, sequentialWaitMs: 0, deduplicated: 0, retries: 0 },
  native: { decodedCacheBytes: 0, wasmHeapCapacityHighWaterBytes: 0 },
};
const answer = (native: unknown) => ({ native, dataset: { release: 'test' }, diagnostics }) as unknown as RouteResult;
const route = answer({ trip: { summary: { length: 1, time: 60 }, legs: [{ shape: '??', summary: { length: 1, time: 60 }, maneuvers: [] }] } });
const pair = { time: 60, distance: 1 };
const matrix = answer({ sources_to_targets: [[pair, pair], [pair, null]] });
const area = answer({ type: 'FeatureCollection', features: [] });

const initial = useScenario.getState();
const get = () => useScenario.getState();

beforeEach(() => {
  vi.clearAllMocks();
  useScenario.setState(initial, true);
  useView.setState({ autoRoute: true });
  engine.route.mockResolvedValue(route);
  engine.matrix.mockResolvedValue(matrix);
  engine.isochrone.mockResolvedValue(area);
});

describe('modes', () => {
  it('keeps one result per mode and shows the one of the current mode', async () => {
    useScenario.setState({ waypoints: [A, B] });
    await get().run();
    expect(shownResult(get())).toBe(route);
    get().setMode('matrix');
    expect(shownResult(get())).toBeNull();
    await get().run();
    expect(shownResult(get())).toBe(matrix);
    expect(get().requests.matrix).toEqual(engine.matrix.mock.calls[0][0]);
    get().setMode('route');
    expect(shownResult(get())).toBe(route);
    expect(get().requests.route).toEqual(engine.route.mock.calls[0][0]);
  });

  it('calculates an area from one stop, and marks it outdated for what changes it only', async () => {
    useScenario.setState({ waypoints: [A, B], mode: 'isochrone', center: 1 });
    await get().run();
    expect(engine.isochrone.mock.calls[0][0].locations).toEqual([{ lat: B.lat, lon: B.lng }]);
    get().moveWaypoint(0, C);
    expect(isOutdated(get())).toBe(false);
    get().toggleContour(30);
    expect(isOutdated(get())).toBe(true);
    get().toggleContour(30);
    get().setCenter(0);
    expect(isOutdated(get())).toBe(true);
    expect(engine.route).not.toHaveBeenCalled();
  });

  it('keeps the last contour', () => {
    useScenario.setState({ contours: [10] });
    get().toggleContour(10);
    expect(get().contours).toEqual([10]);
  });

  it('refuses more stops than a car accepts, and says how many to remove', async () => {
    useScenario.setState({ waypoints: Array.from({ length: 22 }, (_, index) => stop(106 + index / 100)) });
    await get().run();
    expect(engine.route).not.toHaveBeenCalled();
    expect(get().error?.message).toContain('Hapus 2 titik');
    get().setProfile('motorcycle');
    await get().run();
    expect(engine.route).toHaveBeenCalledOnce();
  });

  it('reports a failure under the task that failed', async () => {
    engine.matrix.mockRejectedValue(Object.assign(new Error('too far'), { code: 'NO_ROUTE', nativeCode: 154 }));
    useScenario.setState({ waypoints: [A, B], mode: 'matrix' });
    await get().run();
    expect([get().status, get().task, get().error?.nativeCode]).toEqual(['error', 'matrix', 154]);
  });
});

describe('editing the list', () => {
  it('replaces or extends the list from a file, up to the limit', () => {
    const points = Array.from({ length: 19 }, (_, index) => stop(106 + index / 100));
    expect(get().importWaypoints(points, true)).toBe(0);
    expect(get().importWaypoints([A, B, C], false)).toBe(2);
    expect(get().waypoints).toHaveLength(20);
    expect(get().waypoints.at(-1)).toEqual(A);
    get().importWaypoints([A, B], true);
    expect(get().waypoints).toEqual([A, B]);
  });

  it('does not route again for a name or a stop, and does for a point that is only passed', async () => {
    useScenario.setState({ waypoints: [A, B, C] });
    await get().run();
    get().editWaypoint(1, { label: 'Gudang', stopMinutes: 15 });
    expect(isOutdated(get())).toBe(false);
    expect(engine.route).toHaveBeenCalledOnce();
    get().editWaypoint(1, { via: true });
    expect(isOutdated(get())).toBe(true);
    await vi.waitFor(() => expect(engine.route).toHaveBeenCalledTimes(2));
    expect(engine.route.mock.calls[1][0].locations[1].type).toBe('via');
  });

  it('moves a stop up or down and keeps the centre on the same place', () => {
    useScenario.setState({ waypoints: [A, B, C], center: 0 });
    get().shiftWaypoint(0, 1);
    expect(get().waypoints).toEqual([B, A, C]);
    expect(get().center).toBe(1);
    get().shiftWaypoint(2, 1);
    expect(get().waypoints).toEqual([B, A, C]);
  });
});

describe('optimizeOrder', () => {
  const ordered = (order: number[]) => answer({ trip: { locations: order.map(original_index => ({ original_index })) } });

  it('puts the stops in the order of the engine, names included, and routes them', async () => {
    engine.optimizedRoute.mockResolvedValue(ordered([0, 2, 1, 3]));
    useScenario.setState({ waypoints: [A, B, C, D] });
    expect(await get().optimizeOrder()).toBe('changed');
    expect(get().waypoints).toEqual([A, C, B, D]);
    await vi.waitFor(() => expect(engine.route).toHaveBeenCalledOnce());
  });

  it('says when the order was already the best one', async () => {
    engine.optimizedRoute.mockResolvedValue(ordered([0, 1, 2, 3]));
    useScenario.setState({ waypoints: [A, B, C, D] });
    expect(await get().optimizeOrder()).toBe('same');
  });

  it('leaves the list alone when the engine fails or answers with an incomplete order', async () => {
    engine.optimizedRoute.mockResolvedValue(ordered([0, 1, 1, 3]));
    useScenario.setState({ waypoints: [A, B, C, D] });
    expect(await get().optimizeOrder()).toBeNull();
    expect(get().waypoints).toEqual([A, B, C, D]);
    expect([get().status, get().task]).toEqual(['error', 'optimize']);
  });
});
