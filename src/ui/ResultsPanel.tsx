import type { KeyboardEvent, ReactNode } from 'react';
import { naiveLocal, naiveMillis } from '../core/leg-timeline';
import { legColor } from '../map/route-layer';
import { useProcessLog } from '../state/process-log';
import { MIN_POINTS, type Mode } from '../core/analysis';
import { PROFILE_LABELS, isOutdated, shownResult, useScenario, type RouteFailure, type Task } from '../state/scenario';
import { useView, type ResultsTab } from '../state/view';
import { IsochroneSummary, MatrixSummary } from './AnalysisResults';
import { EngineReport } from './EngineReport';
import { NO_VALUE, formatElapsed, formatKilometers, formatLocalDateTime, formatShortDuration, formatShortKilometers, formatSpeed } from './format';
import { JsonTab } from './JsonTab';
import { Banner, Switch } from './kit';
import { ProcessLog } from './ProcessLog';
import { RoutingLoader } from './RoutingLoader';
import { routeGeoJson, saveFile, shareUrl } from './share';
import { copyText } from './Toast';
import { useTimeline, type Timeline } from './useTimeline';
import { WelcomeCard } from './WasmExplainer';

const TABS: Array<{ tab: ResultsTab; label: string }> = [
  { tab: 'summary', label: 'Ringkasan' },
  { tab: 'steps', label: 'Belokan' },
  { tab: 'json', label: 'JSON' },
  { tab: 'log', label: 'Log WASM' },
];

/** Arrow keys, Home and End move between the tabs; only the open one is in the Tab order. */
function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
  const target = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: TABS.length - 1 }[event.key];
  if (target === undefined) return;
  event.preventDefault();
  const { tab } = TABS[(target + TABS.length) % TABS.length];
  useView.getState().setResultsTab(tab);
  document.getElementById(`tab-${tab}`)?.focus();
}

/**
 * The right-hand column: the numbers of the current mode, a route's turns, the exact JSON and what
 * the WASM engine did.
 *
 * All tab panels stay mounted and the inactive ones are hidden, so the log keeps its scroll
 * position and the acceptance tests can read every figure without switching tabs. What a run is
 * doing now — loading, failed, or out of date — sits above the tabs' content whichever is open.
 */
export function ResultsPanel({ geometryPoints }: { geometryPoints: number | null }) {
  const active = useView(state => state.resultsTab);
  const running = useProcessLog(state => state.run !== null);
  const mode = useScenario(state => state.mode);
  const result = useScenario(shownResult);
  const status = useScenario(state => state.status);
  const error = useScenario(state => state.error);

  return (
    <aside
      data-testid="results-panel"
      aria-label="Hasil"
      className="flex shrink-0 flex-col border-border bg-surface max-desk:border-t-2 desk:w-[380px] desk:overflow-y-auto desk:border-l-2"
    >
      <div role="tablist" aria-label="Hasil" className="sticky top-0 z-10 flex shrink-0 gap-1border-b-2 border-border bg-surface px-4 pt-2 desk:px-5">
        {TABS.map(({ tab, label }, index) => {
          const on = tab === active;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`tab-${tab}`}
              data-testid={`tab-${tab}`}
              aria-selected={on}
              aria-controls={`panel-${tab}`}
              tabIndex={on ? 0 : -1}
              onKeyDown={event => moveTab(event, index)}
              className={`-mb-0.5 flex min-h-11 items-center gap-1.5 border-b-[3px] px-2 py-2.5 min-[400px]:px-2.5 text-[14px] leading-5 -outline-offset-4 ${on ? 'border-text font-bold' : 'border-transparent text-text-muted hover:text-text'}`}
              onClick={() => useView.getState().setResultsTab(tab)}
            >
              {label}
              {tab === 'log' && running ? <span className="dot-live size-2 rounded-pill bg-route" aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>

      {/* Only the log is bounded by the panel, so it scrolls inside itself; the other tabs scroll the panel. */}
      <div className={`flex flex-1 flex-col gap-4 p-4 desk:p-5 ${active === 'log' ? 'desk:min-h-0' : ''}`}>
        <RoutingLoader />
        {error ? <ErrorCard error={error} cancelled={status === 'cancelled'} /> : null}
        <StaleNotice />

        <TabPanel tab="summary" active={active}>
          {!result ? (status === 'routing' || error ? null : <Empty mode={mode} />)
            : mode === 'matrix' ? <MatrixSummary /> : mode === 'isochrone' ? <IsochroneSummary /> : <Summary />}
          {result ? null : <WelcomeCard />}
          <EngineReport geometryPoints={geometryPoints} />
          {result && mode === 'route' ? <ShareRow /> : null}
        </TabPanel>
        <TabPanel tab="steps" active={active}>
          {result && mode === 'route' ? <Directions /> : (
            <p className="py-6 text-center text-[14px] leading-5 text-text-muted">
              {mode === 'route' ? 'Daftar belokan akan muncul setelah rute dihitung.' : 'Daftar belokan hanya ada di mode Rute.'}
            </p>
          )}
        </TabPanel>
        <TabPanel tab="json" active={active}>
          <JsonTab visible={active === 'json'} />
        </TabPanel>
        <TabPanel tab="log" active={active}>
          <ProcessLog visible={active === 'log'} />
        </TabPanel>
      </div>
    </aside>
  );
}

function TabPanel({ tab, active, children }: { tab: ResultsTab; active: ResultsTab; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} hidden={tab !== active} className={tab === active ? `flex flex-1 flex-col gap-4 ${tab === 'log' ? 'desk:min-h-0' : ''}` : undefined}>
      {children}
    </div>
  );
}

const EMPTY_TEXT: Record<Mode, { title: string; todo: string }> = {
  route: { title: 'Belum ada rute', todo: 'Taruh dua titik di peta, lalu tekan Hitung rute. Hasilnya akan muncul di sini.' },
  matrix: { title: 'Belum ada matriks', todo: 'Taruh atau impor beberapa titik, lalu tekan Hitung matriks. Tabelnya akan muncul di sini.' },
  isochrone: { title: 'Belum ada jangkauan', todo: 'Taruh satu titik di peta, lalu tekan Hitung jangkauan. Areanya akan digambar di peta.' },
};

function Empty({ mode }: { mode: Mode }) {
  return (
    <div className="flex flex-col items-center gap-3 py-5 text-center">
      <div className="flex size-[72px] items-center justify-center rounded-[16px] border-2 border-border bg-surface-sunken shadow-[3px_3px_0_#1C1C1E]">
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#1C1C1E" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
          <circle cx="6" cy="18" r="2.5" />
          <circle cx="18" cy="6" r="2.5" />
          <path d="M8 16c4-1 2-7 8-8" strokeDasharray="3 3" />
        </svg>
      </div>
      <p className="font-display text-[22px] leading-7 font-extrabold">{EMPTY_TEXT[mode].title}</p>
      <p className="max-w-[300px] text-[14px] leading-5 text-text-body">{EMPTY_TEXT[mode].todo}</p>
    </div>
  );
}

/** What went wrong and what to try next; the engine's own code and message stay visible beside it. */
const ERROR_TEXT: Record<string, { title: string; hint?: string }> = {
  CANCELLED: { title: 'Perhitungan dihentikan', hint: 'Data jalan di memori ikut dihapus, jadi perhitungan berikutnya perlu mengunduhnya lagi.' },
  TIMEOUT: { title: 'Perhitungan melewati batas waktu', hint: 'Coba jarak yang lebih pendek, atau pilih Mobil atau Motor karena keduanya lebih cepat dihitung.' },
  QUEUE_TIMEOUT: { title: 'Antrean perhitungan terlalu lama', hint: 'Tunggu sebentar, lalu coba lagi.' },
  NO_ROUTE: { title: 'Tidak ada jalan yang menyambungkan titik ini', hint: 'Geser salah satu titik ke jalan lain, atau ubah opsi rutenya.' },
  LOCATION_NOT_FOUND: { title: 'Ada titik yang jauh dari jalan', hint: 'Geser titik itu ke dekat jalan yang bisa dilalui kendaraan ini.' },
  OUTSIDE_COVERAGE: { title: 'Ada titik di luar Indonesia', hint: 'Data jalannya hanya mencakup Indonesia. Pindahkan titik itu, lalu hitung lagi.' },
  INVALID_REQUEST: { title: 'Permintaan belum lengkap' },
  RESOURCE_LIMIT: { title: 'Memori browser tidak cukup', hint: 'Coba jarak yang lebih pendek, atau tutup dulu tab lain.' },
  NETWORK: { title: 'Data jalan gagal diunduh', hint: 'Periksa koneksi internet, lalu coba lagi.' },
  CONFIG: { title: 'Mesin rute belum diatur' },
};

const TASK_NOUNS: Record<Task, string> = { route: 'Rute', matrix: 'Matriks', isochrone: 'Jangkauan', optimize: 'Urutan titik' };

/** Run again what failed or went out of date. */
const again = (task: Task) => {
  const { run, optimizeOrder } = useScenario.getState();
  void (task === 'optimize' ? optimizeOrder() : run());
};

function ErrorCard({ error, cancelled }: { error: RouteFailure; cancelled: boolean }) {
  const canRun = useScenario(state => state.waypoints.length >= MIN_POINTS[state.mode]);
  const task = useScenario(state => state.task);
  const { title, hint } = ERROR_TEXT[error.code] ?? { title: `${TASK_NOUNS[task]} gagal dihitung`, hint: 'Coba hitung lagi. Rincian prosesnya ada di tab Log WASM.' };
  return (
    <div data-testid="panel-error" role="alert" className="card enter flex flex-col items-start gap-2.5 p-4">
      <p className={`badge ${cancelled ? 'bg-surface-sunken' : 'bg-danger text-danger-ink'}`}>
        {error.code}{error.nativeCode === undefined ? '' : ` · native ${error.nativeCode}`}
      </p>
      <p className="text-[15px] leading-[21px] font-bold">{title}</p>
      <p className="max-w-full text-[13px] leading-5 break-words text-text-body">{hint ?? error.message}</p>
      {hint && !cancelled ? <p className="max-w-full font-mono text-[11px] leading-4 break-words text-text-muted">{error.message}</p> : null}
      {canRun ? <button type="button" className="btn btn-sm" onClick={() => again(task)}>Coba lagi</button> : null}
    </div>
  );
}

function StaleNotice() {
  const stale = useScenario(isOutdated);
  const mode = useScenario(state => state.mode);
  const canRun = useScenario(state => state.waypoints.length >= MIN_POINTS[state.mode]);
  const routing = useScenario(state => state.status === 'routing');
  if (!stale || routing) return null;
  const [what, noun] = { route: ['Rute di peta', 'rute'], matrix: ['Tabel matriks', 'tabel'], isochrone: ['Area di peta', 'area'] }[mode];
  return (
    <Banner tone="warning" role="status" testId="result-stale">
      <p><strong>{what} belum diperbarui.</strong> Titik atau pengaturannya sudah berubah sejak {noun} ini dihitung.</p>
      <button type="button" className="btn btn-sm text-text" disabled={!canRun} onClick={() => void useScenario.getState().run()}>Hitung ulang</button>
    </Banner>
  );
}

function Summary() {
  const result = useScenario(state => state.result);
  const inputs = useScenario(state => state.resultFor);
  const animate = useView(state => state.animate);
  const timeline = useTimeline();
  if (!result || !timeline) return null;
  const { summary } = result.native.trip;
  const { times } = timeline;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Stat label="Jarak" value={formatShortKilometers(summary.length)} className="bg-highlight-soft" />
        <Stat label="Waktu tempuh" value={formatShortDuration(summary.time)} className="bg-surface" />
        <Stat label="Tiba sekitar" value={times.at(-1)?.clock ?? NO_VALUE} className="bg-success" />
      </div>
      <div data-testid="result-summary" className="-mt-1.5 text-[13px] leading-[18px] text-text-body">
        <p>
          {inputs ? PROFILE_LABELS[inputs.profile] : ''}
          {times[0] ? ` · berangkat ${formatLocalDateTime(times[0].local)}` : ''}
        </p>
        <p className="text-[12px] leading-[17px] text-text-muted">Selesai dihitung dalam {formatElapsed(result.diagnostics.routeMs)}{result.diagnostics.loader.tileDownloads > 0 ? ', termasuk mengunduh tile' : ''}.</p>
      </div>
      <LegTable timeline={timeline} />
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <Switch label="Animasikan rute" testId="toggle-animate" checked={animate} onChange={checked => useView.getState().setAnimate(checked)} />
        </div>
        <button type="button" data-testid="replay-animation" className="link" disabled={!animate} onClick={() => useView.getState().replayAnimation()}>Putar ulang</button>
      </div>
    </>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className: string }) {
  return (
    <div className={`flex flex-auto flex-col gap-0.5 rounded-[12px] border-2 border-border px-3 py-2 ${className}`}>
      <p className="font-mono text-[10px] leading-4 tracking-[0.04em] whitespace-nowrap text-text-body uppercase">{label}</p>
      <p className="font-display text-[20px] leading-[26px] font-extrabold whitespace-nowrap">{value}</p>
    </div>
  );
}

/** Distance, time, mean speed and arrival clock for every leg, keyed to the map's leg colours. */
function LegTable({ timeline }: { timeline: Timeline }) {
  const { legs, times, labels, stopSeconds } = timeline;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="overflow-x-auto rounded-md border-2 border-border">
        <table data-testid="leg-table" className="w-full border-collapse font-mono text-[11px] leading-4 whitespace-nowrap [&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2 [&_th]:py-1.5 [&_th]:font-normal [&_th]:text-text-muted">
          <thead>
            <tr className="bg-bg text-right">
              <th scope="col" className="text-left">Segmen</th>
              <th scope="col">Jarak</th>
              <th scope="col">Waktu</th>
              <th scope="col" title="Kecepatan rata-rata">Rata-rata</th>
              <th scope="col">Tiba</th>
            </tr>
          </thead>
          <tbody>
            {legs.map(leg => (
              <tr key={leg.index} data-testid={`leg-row-${leg.index}`} className="border-t-[1.5px] border-surface-sunken text-right">
                <td className="text-left font-bold">
                  <span className="mr-1.5 inline-block h-2.5 w-3.5 rounded-[3px] border-[1.5px] border-border align-middle" style={{ background: legColor(leg.index) }} aria-hidden="true" />
                  {labels[leg.index]} → {labels[leg.index + 1]}
                </td>
                <td title={formatKilometers(leg.lengthKm)}>{formatShortKilometers(leg.lengthKm)}</td>
                <td>{formatShortDuration(leg.timeSeconds)}</td>
                <td>{formatSpeed(leg.speedKmh)}</td>
                <td className="font-bold">{times[leg.index + 1]?.clock ?? NO_VALUE}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {stopSeconds > 0 || legs.length > 1 ? (
        <p data-testid="stop-note" className="text-[12px] leading-[17px] text-text-muted">
          {stopSeconds > 0
            ? `Jam tiba sudah termasuk ${formatShortDuration(stopSeconds)} waktu berhenti, tetapi rutenya sendiri dihitung tanpa jeda itu.`
            : 'Jam tiba dihitung dari waktu tempuh saja. Isi waktu berhenti lewat tombol Ubah di daftar titik.'}
        </p>
      ) : null}
    </div>
  );
}

/** Turn-by-turn list, one block per leg, with the clock at which each step starts. */
function Directions() {
  const result = useScenario(state => state.result);
  const timeline = useTimeline();
  if (!result || !timeline) return null;
  const { legs } = result.native.trip;
  const { labels } = timeline;
  const start = timeline.times[0] ? naiveMillis(timeline.times[0].local) : null;
  const clockAt = (seconds: number) => (start === null ? '' : naiveLocal(Math.round((start + seconds * 1000) / 60000) * 60000).slice(11, 16));
  let elapsed = 0;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end justify-between">
        <h2 className="label">Petunjuk arah</h2>
        <p className="font-mono text-[10px] text-text-muted">jam · jarak · durasi</p>
      </div>
      <p className="text-[12px] leading-[17px] text-text-muted">Petunjuknya masih berbahasa Inggris karena mesin WASM ini belum memuat bahasa Indonesia.</p>
      <ol data-testid="instructions" className="flex flex-col">
        {legs.flatMap((leg, legIndex) => {
          const figures = timeline.legs[legIndex];
          const to = labels[legIndex + 1];
          const header = legs.length > 1 ? [(
            <li key={`leg-${legIndex}`} className="mt-2 flex items-center justify-between gap-2 rounded-sm border-2 border-l-[5px] border-border bg-bg px-2 py-1.5 first:mt-0" style={{ borderLeftColor: legColor(legIndex) }}>
              <span className="text-[13px] leading-[18px] font-bold">Segmen {legIndex + 1} · {labels[legIndex]} → {to}</span>
              <span className="font-mono text-[11px] text-text-body">{formatShortKilometers(figures.lengthKm)} · {formatShortDuration(figures.timeSeconds)}</span>
            </li>
          )] : [];
          return [...header, ...leg.maneuvers.map((maneuver, index) => {
            const at = clockAt(elapsed + timeline.pauses[legIndex]);
            elapsed += maneuver.time;
            const key = `${legIndex}-${index}`;
            if (index === leg.maneuvers.length - 1) {
              const last = legIndex === legs.length - 1;
              return (
                <li key={key} className={`mt-1 flex gap-2.5 rounded-sm border-2 border-border px-2 py-1.5 ${last ? 'bg-highlight' : 'bg-text text-surface'}`}>
                  <Clock value={at} className={last ? '' : 'text-highlight'} />
                  <span className="min-w-0 text-[13px] leading-[18px]"><strong>Tiba di {to}</strong><span className="block">{maneuver.instruction}</span></span>
                </li>
              );
            }
            return (
              <li key={key} className="flex gap-2.5 border-b-[1.5px] border-surface-sunken py-2">
                <Clock value={at} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[13px] leading-[18px]">{maneuver.instruction}</span>
                  <span className="font-mono text-[11px] leading-4 text-text-muted">{formatShortKilometers(maneuver.length)} · {formatShortDuration(maneuver.time)}</span>
                </span>
              </li>
            );
          })];
        })}
      </ol>
    </div>
  );
}

function Clock({ value, className = '' }: { value: string; className?: string }) {
  return <span className={`w-10 shrink-0 font-mono text-[12px] leading-[18px] font-bold ${className}`}>{value} </span>;
}

/** Take the route elsewhere: its link, or its geometry as GeoJSON. */
function ShareRow() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <button type="button" data-testid="copy-url-result" className="link" onClick={() => void copyText(shareUrl(), 'Tautan rute')}>Salin tautan</button>
      <button type="button" data-testid="copy-geojson" className="link" onClick={() => void copyText(routeGeoJson(), 'GeoJSON rute')}>Salin GeoJSON</button>
      <button type="button" data-testid="download-geojson" className="link" onClick={() => saveFile('rute.geojson', 'application/geo+json', routeGeoJson())}>Unduh GeoJSON</button>
    </div>
  );
}
