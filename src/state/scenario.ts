import { create } from 'zustand';
import type { ProgressEvent as SdkProgress, RouteResult } from 'valhalla-browser';
import { CONTOUR_MINUTES, MIN_POINTS, buildIsochroneRequest, buildMatrixRequest, isochroneBands, matrixCells, optimizedOrder, type Mode } from '../core/analysis';
import { buildRouteRequest, isVia, type Profile, type TimeMode, type Waypoint } from '../core/request-builder';
import { planGageRequest, type GagePlan } from '../core/gage-request';
import { findCorridorCrossings, type CrossingReport } from '../core/gage-crossing';
import { type LngLat } from '../core/gage-geometry';
import { type PlateParity } from '../core/ganjil-genap';
import { BUFFER_METERS, CORRIDORS } from '../core/gage-corridors';
import { WIB_OFFSET_MS, naiveLocal, type RunClock } from '../core/leg-timeline';
import type { SharedScenario } from '../core/share-url';
import { routeCoordinates } from '../map/route-layer';
import { createRouteClient, installLastRequestHook, type RouteClient } from '../router/client';
import { formatBytes, formatDuration, formatKilometers } from '../ui/format';
import { useProcessLog } from './process-log';
import { useView } from './view';

export type OptionValue = number | boolean | string;

/** One control in the deliberately small costing-option surface. */
export interface OptionControl {
  key: string;
  label: string;
  kind: 'preference' | 'number' | 'boolean';
  /** Unit shown next to a number input. */
  unit?: string;
  /** Native default, shown as the placeholder so an empty field means "let Valhalla decide". */
  placeholder?: string;
}

const TOP_SPEED: OptionControl = { key: 'top_speed', label: 'Kecepatan maksimum', kind: 'number', unit: 'km/jam', placeholder: 'bawaan' };
const USE_HIGHWAYS: OptionControl = { key: 'use_highways', label: 'Jalan bebas hambatan', kind: 'preference' };
const USE_TOLLS: OptionControl = { key: 'use_tolls', label: 'Jalan tol', kind: 'preference' };
const USE_FERRY: OptionControl = { key: 'use_ferry', label: 'Kapal feri', kind: 'preference' };
const USE_TRAILS: OptionControl = { key: 'use_trails', label: 'Jalur off-road', kind: 'preference' };
const HAZMAT: OptionControl = { key: 'hazmat', label: 'Muatan B3 (hazmat)', kind: 'boolean' };

/**
 * The options each profile accepts.
 *
 * This mirrors the SDK validator's allow-list (`COSTING_OPTIONS` plus `BASE_COSTING_OPTIONS`): a
 * key outside it is rejected with `INVALID_REQUEST: Unsupported option`, so the panel must never
 * show a control the active profile cannot send. `top_speed` is absent for bicycle and pedestrian,
 * and `use_highways`/`use_tolls` are absent for motor_scooter, bicycle and pedestrian.
 */
export const PROFILE_OPTIONS: Record<Profile, OptionControl[]> = {
  auto: [TOP_SPEED, USE_HIGHWAYS, USE_TOLLS, USE_FERRY],
  motorcycle: [TOP_SPEED, USE_HIGHWAYS, USE_TOLLS, USE_FERRY, USE_TRAILS],
  motor_scooter: [TOP_SPEED, USE_FERRY],
  truck: [
    TOP_SPEED, USE_HIGHWAYS, USE_TOLLS, USE_FERRY,
    { key: 'height', label: 'Tinggi', kind: 'number', unit: 'm', placeholder: 'bawaan' },
    { key: 'width', label: 'Lebar', kind: 'number', unit: 'm', placeholder: 'bawaan' },
    { key: 'length', label: 'Panjang', kind: 'number', unit: 'm', placeholder: 'bawaan' },
    { key: 'weight', label: 'Berat', kind: 'number', unit: 'ton', placeholder: 'bawaan' },
    { key: 'axle_load', label: 'Beban gandar', kind: 'number', unit: 'ton', placeholder: 'bawaan' },
    HAZMAT,
  ],
  bicycle: [USE_FERRY],
  pedestrian: [USE_FERRY],
};

/** Profiles this runtime cannot finish a routine 11 km route for inside a sane budget. */
export const SLOW_PROFILES: readonly Profile[] = ['bicycle', 'pedestrian'];

export const PROFILE_LABELS: Record<Profile, string> = {
  auto: 'Mobil',
  motorcycle: 'Motor',
  motor_scooter: 'Skuter',
  truck: 'Truk',
  bicycle: 'Sepeda',
  pedestrian: 'Jalan kaki',
};

/** An SDK or validation failure, kept verbatim so native codes stay meaningful. */
export interface RouteFailure {
  code: string;
  message: string;
  nativeCode?: number;
  retryable?: boolean;
}

export type RouteStatus = 'idle' | 'routing' | 'done' | 'error' | 'cancelled';

/** The controls a result was calculated for, so the UI can tell when the route on screen is stale. */
export interface ResultInputs {
  waypoints: Waypoint[];
  profile: Profile;
  timeMode: TimeMode;
  departure: string;
  options: Record<string, OptionValue>;
  plateParity: PlateParity;
}

/** A matrix or isochrone on screen, with what it was calculated for. */
export interface Analysis {
  result: RouteResult;
  /** Every stop for a matrix, only the centre for an isochrone. */
  waypoints: Waypoint[];
  profile: Profile;
  options: Record<string, OptionValue>;
  contours: number[];
}

/** What the engine is calculating, for the words of the loader. */
export type Task = Mode | 'optimize';

export interface ScenarioState {
  /** What the run button calculates. */
  mode: Mode;
  /** The calculation in progress, or the last one. */
  task: Task;
  matrix: Analysis | null;
  isochrone: Analysis | null;
  /** Travel times of the isochrone, in minutes. */
  contours: number[];
  /** Index of the stop an isochrone starts from; read it with {@link centerIndex}. */
  center: number;
  /** The last request of each mode, for the JSON tab. */
  requests: Partial<Record<Mode, unknown>>;
  waypoints: Waypoint[];
  profile: Profile;
  timeMode: TimeMode;
  departure: string;
  options: Record<string, OptionValue>;
  /** Declared plate parity for the ganjil-genap rule; `off` means the constraint is not applied. */
  plateParity: PlateParity;
  result: RouteResult | null;
  status: RouteStatus;
  error: RouteFailure | null;
  progress: SdkProgress | null;
  /**
   * The constraint plan of the route on screen, so the panel reports what that route requested.
   * Saved together with `result`: a run that fails or is cancelled leaves the previous plan in place.
   */
  gage: GagePlan | null;
  /** Corridors the returned route still runs through; null before the first route. */
  crossings: CrossingReport | null;
  /** The time control as it was when `result` was requested, so waypoint clocks match the route. */
  resultClock: RunClock | null;
  /** What `result` was requested for; compared with the controls by {@link isResultStale}. */
  resultFor: ResultInputs | null;
  /** A run asked for while another was in progress; it starts as soon as that one settles. */
  rerunQueued: boolean;
  /** @returns False when the stop limit is reached and nothing was added. */
  addWaypoint(point: Waypoint): boolean;
  /** Move one stop, e.g. after its marker was dragged. */
  moveWaypoint(index: number, point: Waypoint): void;
  /** Change the name, the stop minutes or the kind of one stop. */
  editWaypoint(index: number, patch: Partial<Pick<Waypoint, 'label' | 'stopMinutes' | 'via'>>): void;
  /** Swap one stop with the one before (-1) or after it (1). */
  shiftWaypoint(index: number, by: -1 | 1): void;
  /**
   * Take a list of stops from a file.
   * @returns How many of them did not fit under the stop limit.
   */
  importWaypoints(points: Waypoint[], replace: boolean): number;
  removeWaypoint(index: number): void;
  reverseWaypoints(): void;
  clearWaypoints(): void;
  setMode(mode: Mode): void;
  setCenter(index: number): void;
  /** Add or remove one contour; the last one cannot be removed. */
  toggleContour(minutes: number): void;
  /**
   * Let the engine choose the fastest order of the stops between A and B, then route in that order.
   * @returns What happened to the list, or null when nothing was calculated.
   */
  optimizeOrder(): Promise<'changed' | 'same' | null>;
  setProfile(profile: Profile): void;
  setTime(timeMode: TimeMode, departure?: string): void;
  setOption(key: string, value: OptionValue | undefined): void;
  setPlateParity(plateParity: PlateParity): void;
  /** Re-derive the constraint plan from the current state, for the panel's live status line. */
  gagePlan(): GagePlan;
  /** Seed the scenario from a shared link; fields the link did not carry keep their defaults. */
  hydrate(shared: Partial<SharedScenario>): void;
  run(): Promise<void>;
  /**
   * Run now, or once the route in progress settles.
   * @remarks Used by the auto-route on drag: cancelling a running route terminates the worker and
   *   drops its tile cache, so a drag during a cold route waits for it instead of throwing it away.
   */
  requestRun(): void;
  cancel(): void;
}

export const MAX_WAYPOINTS = 25;

/**
 * Most stops the engine accepts for a profile. The dataset sets `service_limits.auto.max_locations`
 * to 20 and allows more for the others, where the list's own limit applies.
 */
export const stopLimit = (profile: Profile): number => (profile === 'auto' ? 20 : MAX_WAYPOINTS);

/** Why no more stops can be added, for every place that adds one. */
export const stopLimitText = (profile: Profile): string => `${PROFILE_LABELS[profile]} dibatasi ${stopLimit(profile)} titik. Hapus satu titik dulu.`;

/** The stop an isochrone starts from, whatever was removed from the list since it was chosen. */
export const centerIndex = (state: Pick<ScenarioState, 'center' | 'waypoints'>): number => Math.max(0, Math.min(state.center, state.waypoints.length - 1));

/** Same places in the same order, and the same ones only passed; names and stop minutes do not count. */
const sameStops = (a: Waypoint[], b: Waypoint[]) => a.length === b.length
  && a.every((point, index) => point.lat === b[index].lat && point.lng === b[index].lng && isVia(a, index) === isVia(b, index));

/**
 * The shared options each control of `profile` can display: preferences 0 or 1, a checked box as
 * `true`, a positive number.
 */
export function acceptedOptions(profile: Profile, options: Record<string, OptionValue>): Record<string, OptionValue> {
  const accepted: Record<string, OptionValue> = {};
  for (const control of PROFILE_OPTIONS[profile]) {
    const value = options[control.key];
    if (control.kind === 'preference' ? value === 0 || value === 1
      : control.kind === 'boolean' ? value === true
        : typeof value === 'number' && Number.isFinite(value) && value > 0) accepted[control.key] = value;
  }
  return accepted;
}

/** Same option values, whatever order they were set in. */
function sameOptions(a: Record<string, OptionValue>, b: Record<string, OptionValue>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.is(a[key], b[key]));
}

/** Whether the route on screen was calculated for the stops currently listed. */
export function resultMatchesStops(state: Pick<ScenarioState, 'result' | 'resultFor' | 'waypoints'>): boolean {
  return Boolean(state.result && state.resultFor && sameStops(state.resultFor.waypoints, state.waypoints));
}

/**
 * Whether the route on screen no longer answers the controls: a stop, the profile, the time, an
 * option or the plate parity changed after it was requested.
 */
export function isResultStale(state: Pick<ScenarioState, 'result' | 'resultFor' | 'waypoints' | 'profile' | 'timeMode' | 'departure' | 'options' | 'plateParity'>): boolean {
  if (!state.result || !state.resultFor) return false;
  const inputs = state.resultFor;
  return !sameStops(inputs.waypoints, state.waypoints)
    || inputs.profile !== state.profile
    || inputs.timeMode !== state.timeMode
    || (state.timeMode !== 'now' && inputs.departure !== state.departure)
    || inputs.plateParity !== state.plateParity
    || !sameOptions(inputs.options, state.options);
}

/** Whether what is on screen for the current mode no longer answers the controls. */
export function isOutdated(state: ScenarioState): boolean {
  if (state.mode === 'route') return isResultStale(state);
  const shown = state[state.mode];
  if (!shown) return false;
  const places = (points: Waypoint[]) => points.map(point => `${point.lat},${point.lng}`).join(';');
  const now = state.mode === 'matrix' ? state.waypoints : state.waypoints.slice(centerIndex(state), centerIndex(state) + 1);
  return places(shown.waypoints) !== places(now)
    || shown.profile !== state.profile
    || !sameOptions(shown.options, state.options)
    || (state.mode === 'isochrone' && shown.contours.join() !== state.contours.join());
}

/** The engine's answer on screen for the current mode. */
export const shownResult = (state: Pick<ScenarioState, 'mode' | 'result' | 'matrix' | 'isochrone'>): RouteResult | null =>
  (state.mode === 'route' ? state.result : state[state.mode]?.result ?? null);

/** Everything a result carries, cleared together so nothing of an old route outlives it. */
const NO_RESULT = { result: null, resultFor: null, resultClock: null, gage: null, crossings: null } as const;

/**
 * `datetime-local` value for the next whole hour, in WIB.
 *
 * The control is read as a WIB wall clock everywhere else (`wibInstant`, the ganjil-genap rule), so
 * its default is too. Using the browser's zone made a Singapore or Tokyo visitor start one or two
 * hours ahead of the Jakarta clock the rule then evaluated.
 */
export function defaultDeparture(now: Date = new Date()): string {
  const hour = 3600000;
  return naiveLocal(Math.floor((now.getTime() + WIB_OFFSET_MS) / hour) * hour + hour);
}

/** Date part of a `datetime-local` value, so a preset keeps the day the user is looking at. */
export function withPresetHour(departure: string, hour: number): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(departure)?.[0] ?? defaultDeparture().slice(0, 10);
  return `${day}T${String(hour).padStart(2, '0')}:00`;
}

/** Turn any thrown value into the verbatim failure the results panel shows. */
export function toRouteFailure(error: unknown): RouteFailure {
  const candidate = error as { code?: unknown; message?: unknown; nativeCode?: unknown; retryable?: unknown } | null;
  const code = typeof candidate?.code === 'string' ? candidate.code : 'RUNTIME';
  const message = typeof candidate?.message === 'string' && candidate.message ? candidate.message : String(error);
  return {
    code,
    message,
    ...(typeof candidate?.nativeCode === 'number' ? { nativeCode: candidate.nativeCode } : {}),
    ...(typeof candidate?.retryable === 'boolean' ? { retryable: candidate.retryable } : {}),
  };
}

/** The geometry the constraint is judged against: the last route if there is one, else the stops. */
export function geometryForGage(state: Pick<ScenarioState, 'result' | 'waypoints'> & Partial<Pick<ScenarioState, 'resultFor'>>): LngLat[] {
  // A route calculated for other stops says nothing about where these stops will go: planning from
  // it picked corridors near the old route (e.g. rings from central Jakarta for a trip that was
  // moved to Bekasi). The old geometry is used only while it still belongs to the listed stops.
  const current = state.resultFor === undefined || (state.resultFor !== null && sameStops(state.resultFor.waypoints, state.waypoints));
  if (state.result && current) return routeCoordinates(state.result);
  return state.waypoints.map(point => [point.lng, point.lat] as LngLat);
}

/**
 * Plan the ganjil-genap constraint for a scenario, without routing anything.
 *
 * @param state - The fields the plan depends on.
 * @returns The verdict, the rings the request would carry and what the budget left out.
 * @remarks Pure and cheap (bounding-box tests over 30 rings), so the panel can call it on every
 *   render and a scenario's status line never lags behind its controls. The wall clock passed here
 *   is read only for a `now` scenario: a `depart`/`arrive` value that does not parse returns a
 *   refusal plan rather than a verdict at the host's current time.
 */
export function gagePlanFrom(state: Pick<ScenarioState, 'plateParity' | 'profile' | 'timeMode' | 'departure' | 'result' | 'waypoints'> & Partial<Pick<ScenarioState, 'resultFor'>>): GagePlan {
  return planGageRequest({
    plateParity: state.plateParity,
    profile: state.profile,
    timeMode: state.timeMode,
    departure: state.departure,
    geometry: geometryForGage(state),
    corridors: CORRIDORS,
    bufferMeters: BUFFER_METERS,
    now: new Date(),
  });
}

/** The most recent request `run()` handed to the SDK, exposed read-only for the acceptance test. */
let lastRequest: unknown;
installLastRequestHook(() => lastRequest);

const MANIFEST_URL: string | undefined = import.meta.env.VITE_MANIFEST_URL;

let client: RouteClient | undefined;
/**
 * Bumped by every run and by clearing the stops. A run applies its outcome only while it is still the
 * latest: a route that finishes after the user cleared the list, or after a newer run started, must
 * not paint itself back onto the map.
 */
let runGeneration = 0;

/** Re-route after an edit to the stops, when the user asked for that and a route is on screen. */
function autoRouteAfterEdit(): void {
  const state = useScenario.getState();
  if (state.mode !== 'route' || !useView.getState().autoRoute || state.waypoints.length < 2) return;
  if (!state.result && state.status !== 'routing') return;
  state.requestRun();
}
/** Whether the session's startup measurements were logged already; they are read once. */
let startupLogged = false;

/**
 * The application's single SDK session, created on first use.
 * @returns The client, or undefined when the build has no `VITE_MANIFEST_URL`.
 */
function routeClient(): RouteClient | undefined {
  if (!MANIFEST_URL) return undefined;
  if (!client) useProcessLog.getState().push('info', 'Membuat sesi Valhalla: Web Worker + modul WASM (sekali per sesi).');
  return (client ??= createRouteClient(MANIFEST_URL, {
    onProgress: event => {
      useScenario.setState({ progress: event });
      useProcessLog.getState().progress(event);
    },
  }));
}

const log = (...args: Parameters<ReturnType<typeof useProcessLog.getState>['push']>) => useProcessLog.getState().push(...args);

const integer = (value: number) => Math.round(value).toLocaleString('id-ID');

/**
 * One operation of the engine, from the first progress event to its outcome in the store.
 *
 * Every mode goes through here, because they share one worker: only one of them runs at a time, a
 * cancel or a cleared list supersedes it, and its failure is reported the same way.
 *
 * @param opening - First line of the log for this operation.
 * @param call - Starts the operation on the session.
 * @param apply - Puts the answer in the store; not called when the operation was superseded.
 */
async function calculate(task: Task, opening: string, request: unknown, call: (active: RouteClient) => Promise<RouteResult>, apply: (result: RouteResult) => void): Promise<void> {
  const { getState: get, setState: set } = useScenario;
  const active = routeClient();
  if (!active) {
    set({ status: 'error', error: { code: 'CONFIG', message: 'VITE_MANIFEST_URL belum diatur pada build ini, jadi mesin rute tidak dapat dimuat.' } });
    return;
  }
  const generation = ++runGeneration;
  lastRequest = request;
  set({ status: 'routing', task, error: null, progress: null, rerunQueued: false, ...(task === 'optimize' ? {} : { requests: { ...get().requests, [task]: request } }) });
  const processLog = useProcessLog.getState();
  processLog.beginRun();
  log('info', opening);
  try {
    const result = await call(active);
    if (generation !== runGeneration) {
      log('info', 'Hasilnya dibuang karena titiknya berubah atau perhitungan baru dimulai sebelum yang ini selesai.');
      return;
    }
    const { loader, native } = result.diagnostics;
    apply(result);
    log('info', `Loader: ${loader.tileDownloads} tile diunduh · ${loader.requests} fetch · ${formatBytes(loader.bytes)} · tunggu ${integer(loader.sequentialWaitMs)} ms · dedup ${loader.deduplicated} · retry ${loader.retries}`);
    log('info', `Cache tile: ${result.diagnostics.decodedCacheHits} hit · ${formatBytes(native.decodedCacheBytes)} tersimpan · heap WASM tertinggi ${formatBytes(native.wasmHeapCapacityHighWaterBytes)}`);
    processLog.setSession({ ready: true, decodedCacheBytes: native.decodedCacheBytes, heapHighWaterBytes: native.wasmHeapCapacityHighWaterBytes });
    set({ status: 'done', error: null, progress: null });
    if (!startupLogged) {
      startupLogged = true;
      const startup = await active.startup();
      if (startup) {
        log('info', `Penyiapan mesin: modul WASM ${integer(startup.moduleStartupMs)} ms · graf ${integer(startup.graphStartupMs)} ms · worker siap ${integer(startup.workerReadyMs)} ms · rilis ${startup.release}`);
      }
    }
  } catch (error) {
    // A superseded operation says nothing about the worker a newer one may already be using, and the
    // user has nothing left to read about it on screen.
    if (generation !== runGeneration) return;
    const failure = toRouteFailure(error);
    const cancelled = failure.code === 'CANCELLED';
    // Cancelling terminates the worker, and a runtime failure resets it: either way its cache is gone.
    if (['RUNTIME', 'RESOURCE_LIMIT', 'WORKER_FAILED', 'TIMEOUT', 'CANCELLED'].includes(failure.code)) {
      processLog.setSession({ ready: false, decodedCacheBytes: 0, heapHighWaterBytes: 0 });
    }
    log(cancelled ? 'warn' : 'error', `${failure.code}${failure.nativeCode === undefined ? '' : ` (native ${failure.nativeCode})`}: ${failure.message}`);
    set({ status: cancelled ? 'cancelled' : 'error', error: failure, progress: null, ...(task === 'route' ? { crossings: null } : {}) });
  } finally {
    if (generation === runGeneration) processLog.endRun();
  }
  if (generation !== runGeneration) return;
  if (get().rerunQueued && get().status !== 'cancelled') {
    set({ rerunQueued: false });
    void get().run();
  }
}

/** Refuse a calculation before it reaches the engine. */
const refuse = (message: string) => useScenario.setState({ status: 'error', task: useScenario.getState().mode, error: { code: 'INVALID_REQUEST', message } });

/** `opsi use_tolls=0`, or that none was set. */
const describeOptions = (options: Record<string, OptionValue>) =>
  (Object.keys(options).length > 0 ? `opsi ${Object.entries(options).map(([key, value]) => `${key}=${String(value)}`).join(', ')}` : 'opsi bawaan');

const timing = (result: RouteResult) => `native ${integer(result.diagnostics.routeMs)} ms (host ${integer(result.diagnostics.hostRouteMs)} ms)`;

export const useScenario = create<ScenarioState>((set, get) => ({
  mode: 'route',
  task: 'route',
  matrix: null,
  isochrone: null,
  contours: [CONTOUR_MINUTES[0], CONTOUR_MINUTES[1], CONTOUR_MINUTES[2]],
  center: 0,
  requests: {},
  waypoints: [],
  profile: 'auto',
  timeMode: 'now',
  departure: defaultDeparture(),
  options: {},
  plateParity: 'off',
  result: null,
  status: 'idle',
  error: null,
  progress: null,
  gage: null,
  crossings: null,
  resultClock: null,
  resultFor: null,
  rerunQueued: false,

  addWaypoint(point) {
    const { waypoints, profile } = get();
    if (waypoints.length >= stopLimit(profile)) return false;
    set({ waypoints: [...waypoints, point] });
    return true;
  },
  editWaypoint(index, patch) {
    const before = get().waypoints;
    if (!before[index]) return;
    const waypoints = before.map((point, position) => (position === index ? { ...point, ...patch } : point));
    set({ waypoints });
    if (!sameStops(before, waypoints)) autoRouteAfterEdit();
  },
  shiftWaypoint(index, by) {
    const waypoints = [...get().waypoints];
    const target = index + by;
    if (!waypoints[index] || !waypoints[target]) return;
    [waypoints[index], waypoints[target]] = [waypoints[target], waypoints[index]];
    const center = centerIndex(get());
    set({ waypoints, center: center === index ? target : center === target ? index : center });
    autoRouteAfterEdit();
  },
  importWaypoints(points, replace) {
    if (replace) get().clearWaypoints();
    const all = [...get().waypoints, ...points];
    const waypoints = all.slice(0, stopLimit(get().profile));
    set({ waypoints });
    if (!replace) autoRouteAfterEdit();
    return all.length - waypoints.length;
  },
  setMode(mode) {
    // The panel disables the choice while the engine is busy: an answer must land in its own mode.
    if (get().status === 'routing' || get().mode === mode) return;
    set({ mode, status: 'idle', error: null });
  },
  setCenter(center) {
    set({ center });
  },
  toggleContour(minutes) {
    const { contours } = get();
    const next = contours.includes(minutes) ? contours.filter(value => value !== minutes) : [...contours, minutes].sort((a, b) => a - b);
    if (next.length > 0) set({ contours: next });
  },
  moveWaypoint(index, point) {
    const { waypoints } = get();
    if (index < 0 || index >= waypoints.length) return;
    set({ waypoints: waypoints.map((existing, position) => (position === index ? { ...existing, lng: point.lng, lat: point.lat } : existing)) });
    autoRouteAfterEdit();
  },
  removeWaypoint(index) {
    const waypoints = get().waypoints.filter((_, position) => position !== index);
    const before = centerIndex(get());
    const center = index < before ? before - 1 : before;
    if (waypoints.length >= 2) {
      set({ waypoints, center });
      autoRouteAfterEdit();
      return;
    }
    // One stop cannot have a route: the old one goes, and so does any run still calculating it.
    const { isochrone } = get();
    get().clearWaypoints();
    // An area needs only its centre, so it stays while that stop does.
    set({ waypoints, center: 0, isochrone: waypoints.length > 0 ? isochrone : null });
  },
  reverseWaypoints() {
    const { waypoints } = get();
    set({ waypoints: [...waypoints].reverse(), center: Math.max(0, waypoints.length - 1 - centerIndex(get())) });
    autoRouteAfterEdit();
  },
  clearWaypoints() {
    const routing = get().status === 'routing';
    runGeneration++;
    set({ waypoints: [], center: 0, ...NO_RESULT, matrix: null, isochrone: null, requests: {}, status: 'idle', error: null, progress: null, rerunQueued: false });
    if (routing) {
      useProcessLog.getState().push('warn', 'Titik dihapus saat mesin sedang menghitung, jadi perhitungannya dibatalkan.');
      useProcessLog.getState().endRun();
      client?.cancel();
    }
  },
  setProfile(profile) {
    // Options are per-profile: keep the ones the new profile accepts and drop the rest, so the
    // request can never carry a key the SDK validator rejects.
    const allowed = new Set(PROFILE_OPTIONS[profile].map(control => control.key));
    const options = Object.fromEntries(Object.entries(get().options).filter(([key]) => allowed.has(key)));
    set({ profile, options });
  },
  setTime(timeMode, departure) {
    set(departure === undefined ? { timeMode } : { timeMode, departure });
  },
  setOption(key, value) {
    const options = { ...get().options };
    if (value === undefined) delete options[key];
    else options[key] = value;
    set({ options });
  },
  setPlateParity(plateParity) {
    set({ plateParity });
  },
  gagePlan() {
    return gagePlanFrom(get());
  },
  hydrate(shared) {
    const next: Partial<ScenarioState> = {};
    if (shared.waypoints) next.waypoints = shared.waypoints.slice(0, MAX_WAYPOINTS);
    if (shared.timeMode) next.timeMode = shared.timeMode;
    if (shared.departure) next.departure = shared.departure;
    if (shared.plateParity) next.plateParity = shared.plateParity;
    set(next);
    // Only values a control can show: a link is hand-editable, and `hazmat:1` or `use_tolls:0.5`
    // would otherwise be sent while the panel displays "Bawaan" or an empty box.
    const profile = shared.profile ?? get().profile;
    if (shared.options) set({ options: acceptedOptions(profile, shared.options) });
    // Through `setProfile`, so the option set ends up exactly as a click on the profile would leave it.
    get().setProfile(profile);
  },
  requestRun() {
    if (get().waypoints.length < 2) return;
    if (get().status === 'routing') {
      if (!get().rerunQueued) log('info', 'Titik berubah saat rute sedang dihitung. Rute akan dihitung ulang setelah yang ini selesai.');
      set({ rerunQueued: true });
      return;
    }
    void get().run();
  },
  async run() {
    const { mode, waypoints, profile, timeMode, departure, options, contours } = get();
    if (waypoints.length < MIN_POINTS[mode]) {
      refuse(mode === 'isochrone' ? 'Tambahkan satu titik sebagai pusat jangkauan.' : `Tambahkan minimal dua titik sebelum menghitung ${mode === 'route' ? 'rute' : 'matriks'}.`);
      return;
    }
    // Reachable by choosing Mobil after listing more stops than it accepts, or through a link.
    if (mode !== 'isochrone' && waypoints.length > stopLimit(profile)) {
      refuse(`${PROFILE_LABELS[profile]} dibatasi ${stopLimit(profile)} titik, sedangkan daftarnya berisi ${waypoints.length}. Hapus ${waypoints.length - stopLimit(profile)} titik, atau pilih kendaraan lain.`);
      return;
    }
    if (mode === 'matrix') {
      const request = buildMatrixRequest(waypoints, profile, options);
      await calculate(mode, `Permintaan matriks: ${waypoints.length} × ${waypoints.length} titik · costing ${profile} · ${describeOptions(options)}`, request, active => active.matrix(request), result => {
        const cells = matrixCells(result.native).flat();
        const missing = cells.filter(cell => cell === null).length;
        log('ok', `Matriks selesai: ${cells.length} pasangan${missing > 0 ? `, ${missing} di antaranya tanpa jalan` : ''} · ${timing(result)}`);
        set({ matrix: { result, waypoints, profile, options, contours } });
      });
      return;
    }
    if (mode === 'isochrone') {
      const center = waypoints[centerIndex(get())];
      const request = buildIsochroneRequest(center, contours, profile, options);
      await calculate(mode, `Permintaan jangkauan: ${contours.join(', ')} menit · costing ${profile} · ${describeOptions(options)}`, request, active => active.isochrone(request), result => {
        log('ok', `Jangkauan selesai: ${isochroneBands(result.native).length} area · ${timing(result)}`);
        set({ isochrone: { result, waypoints: [center], profile, options, contours } });
      });
      return;
    }
    // The constraint is planned from the scenario, not from the wall clock, and its rings go into
    // the request only for a `restricted` verdict — every other status leaves `exclude_polygons`
    // off the request entirely, so an existing scenario routes exactly as it did before this layer.
    const gage = gagePlanFrom(get());
    // A departure/arrival box that names no readable time refuses the run instead of being routed at
    // an instant the user never asked for (M-6): the panel's verdict and this refusal come from the
    // same plan, so the two cannot disagree about why nothing was sent.
    if (!gage.evaluation) {
      refuse(gage.refusal ?? 'Waktu tidak terbaca.');
      return;
    }
    const clock: RunClock = { timeMode, departure, startedAt: new Date() };
    const inputs: ResultInputs = { waypoints, profile, timeMode, departure, options, plateParity: get().plateParity };
    const request = buildRouteRequest({
      waypoints, profile, timeMode, departure, options,
      ...(gage.excludePolygons.length > 0 ? { excludePolygons: gage.excludePolygons } : {}),
    });
    const opening = [
      `Permintaan rute: ${waypoints.length} titik · costing ${profile}`,
      timeMode === 'now' ? 'tanpa date_time (sekarang)' : `date_time ${timeMode === 'depart' ? 'depart_at' : 'arrive_by'} ${departure}`,
      describeOptions(options),
      gage.excludePolygons.length > 0 ? `exclude_polygons ${gage.excludePolygons.length} ring` : 'tanpa exclude_polygons',
    ].join(' · ');
    await calculate(mode, opening, request, active => active.route(request), result => {
      const crossings = findCorridorCrossings(routeCoordinates(result), CORRIDORS);
      const { summary, legs } = result.native.trip;
      log('ok', `Rute selesai: ${formatKilometers(summary.length)} · ${formatDuration(summary.time)} · ${legs.length} segmen · ${timing(result)}`);
      if (crossings.count > 0) log('warn', `Rute masih melintasi ${crossings.count} ruas ganjil-genap: ${crossings.corridors.map(corridor => corridor.name).join(', ')}.`);
      set({ result, gage, crossings, resultClock: clock, resultFor: inputs });
    });
  },
  async optimizeOrder() {
    const { waypoints, profile, options, status } = get();
    if (status === 'routing' || waypoints.length < 4 || waypoints.length > stopLimit(profile)) return null;
    // Without a time and without ganjil-genap: this answer only decides the order, and the route
    // calculated right after it carries both.
    const request = buildRouteRequest({ waypoints: waypoints.map(({ lat, lng }) => ({ lat, lng })), profile, timeMode: 'now', departure: '', options });
    let outcome: 'changed' | 'same' | null = null;
    await calculate('optimize', `Permintaan urutan titik: ${waypoints.length} titik · costing ${profile} · ${describeOptions(options)}`, request, active => active.optimizedRoute(request), result => {
      const order = optimizedOrder(result.native, waypoints.length);
      if (!order) throw new Error('optimized_route tidak mengembalikan urutan titik yang lengkap.');
      if (get().waypoints !== waypoints) {
        log('info', 'Urutannya dibuang karena titiknya berubah saat urutan dihitung.');
        return;
      }
      outcome = order.every((index, position) => index === position) ? 'same' : 'changed';
      log('ok', `Urutan titik selesai: ${order.map(index => index + 1).join(' → ')} · ${timing(result)}`);
      set({ waypoints: order.map(index => waypoints[index]), rerunQueued: true });
    });
    return outcome;
  },
  cancel() {
    if (get().status !== 'routing') return;
    // The cancelled run is superseded here, so its rejection (or a startup error that lands after the
    // click) cannot replace "Dibatalkan" with a failure the user did not wait for.
    runGeneration++;
    set({ status: 'cancelled', error: { code: 'CANCELLED', message: 'Perhitungan dibatalkan.' }, progress: null, rerunQueued: false });
    const processLog = useProcessLog.getState();
    processLog.push('warn', 'Perhitungan dibatalkan. Worker dihentikan dan cache tile dihapus.');
    processLog.endRun();
    processLog.setSession({ ready: false, decodedCacheBytes: 0, heapHighWaterBytes: 0 });
    client?.cancel();
  },
}));
