import { useEffect, useState } from 'react';
import type { ProgressEvent as SdkProgress } from 'valhalla-browser';
import { useProcessLog } from '../state/process-log';
import { PROFILE_LABELS, useScenario, type Task } from '../state/scenario';
import { useView } from '../state/view';
import { formatDuration } from './format';
import { Icon } from './kit';
import { useExplainer } from './WasmExplainer';

/** The progress line's own wording; `e2e/*.spec.ts` reads it, including the ` · tile <id>` part. */
export const PROGRESS_TEXT: Record<string, string> = {
  'loading-runtime': 'Memuat mesin Valhalla (WASM)…',
  'initializing-graph': 'Membaca indeks graf…',
  'fetching-tile': 'Mengunduh data jalan…',
  routing: 'Menghitung rute…',
};

const TASK_TEXT: Record<Task, string> = {
  route: PROGRESS_TEXT.routing,
  matrix: 'Menghitung matriks…',
  isochrone: 'Menghitung jangkauan…',
  optimize: 'Mencari urutan tercepat…',
};

type Phase = SdkProgress['phase'];

/** Steps in the order a cold session goes through them. */
const STEPS: Array<{ phases: Phase[]; title: string }> = [
  { phases: ['loading-runtime'], title: 'Mesin WASM' },
  { phases: ['initializing-graph'], title: 'Indeks graf' },
  { phases: ['routing', 'fetching-tile'], title: 'Perhitungan' },
];

/** 100 ms ticks while `running`, as elapsed milliseconds. */
function useTicker(running: boolean, since: number | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [running]);
  return running && since ? Math.max(0, now - since) : 0;
}

/**
 * The routing loader: which stage the WASM worker is in, how long it has taken, how many graph
 * tiles it has read, and a way to stop it or read the full log.
 *
 * Stages come from the SDK's own progress events (`src/state/process-log.ts`). A warm session skips
 * the first two, which the stepper shows as "siap" rather than pretending they ran again.
 */
export function RoutingLoader() {
  const status = useScenario(state => state.status);
  const progress = useScenario(state => state.progress);
  const profile = useScenario(state => state.profile);
  const task = useScenario(state => state.task);
  const waypoints = useScenario(state => (state.task === 'isochrone' ? 1 : state.waypoints.length));
  const rerunQueued = useScenario(state => state.rerunQueued);
  const run = useProcessLog(state => state.run);
  const routing = status === 'routing';
  const elapsed = useTicker(routing, run?.startedAt);
  if (!routing) return null;

  const current = progress?.phase ?? null;
  const currentStep = current ? STEPS.findIndex(step => step.phases.includes(current)) : -1;
  const seen = (step: (typeof STEPS)[number]) => step.phases.some(phase => run?.phases[phase] !== undefined);
  const phaseText = !current || current === 'routing' ? TASK_TEXT[task] : PROGRESS_TEXT[current] ?? TASK_TEXT[task];
  const seconds = Math.floor(elapsed / 1000);
  // A cold session is loading the engine or reading the graph index: the slow, one-off part.
  const cold = run?.phases['loading-runtime'] !== undefined || (run?.tiles ?? 0) > 0;

  return (
    <section data-testid="routing-loader" className="card enter flex shrink-0 flex-col gap-3 p-4">
      <svg width="100%" height="28" viewBox="0 0 240 28" fill="none" aria-hidden="true">
        <path className="route-dash" d="M6 20 C 50 4, 90 26, 130 12 S 210 6, 234 16" stroke="#E8825F" strokeWidth="4" strokeLinecap="round" strokeDasharray="10 8" />
        <circle cx="6" cy="20" r="5" fill="#FFFFFF" stroke="#1C1C1E" strokeWidth="2" />
        <circle cx="234" cy="16" r="5" fill="#F2DE9B" stroke="#1C1C1E" strokeWidth="2" />
      </svg>

      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p data-testid="progress" role="status" className="text-[15px] leading-5 font-bold break-words">
            {phaseText}
            {progress?.tileId ? ` · tile ${progress.tileId}` : ''} · {formatDuration(seconds)}
          </p>
          <p className="mt-0.5 text-[12px] leading-[17px] text-text-muted">
            {waypoints} titik · {PROFILE_LABELS[profile]}
            {rerunQueued ? ' · akan dihitung ulang setelah ini' : ''}
          </p>
        </div>
        <p className="shrink-0 text-right">
          <span className="block font-display text-[22px] leading-6 font-extrabold" data-testid="loader-tiles">{run?.tiles ?? 0}</span>
          <span className="block font-mono text-[10px] leading-4 text-text-muted">TILE</span>
        </p>
      </div>

      <ol className="flex flex-col gap-1.5">
        {STEPS.map((step, index) => {
          const state = index === currentStep ? 'active' : seen(step) || index < currentStep ? 'done' : 'pending';
          const skipped = state === 'done' && !seen(step);
          return (
            <li key={step.title} data-state={state} className={`flex items-center gap-2.5 text-[13px] leading-[18px] ${state === 'pending' ? 'text-text-muted' : ''}`}>
              <span
                aria-hidden="true"
                className={`flex size-[22px] shrink-0 items-center justify-center rounded-pill border-2 font-mono text-[10px] font-bold ${state === 'done' ? 'border-border bg-success' : state === 'active' ? 'border-border bg-highlight' : 'border-border-dashed'}`}
              >
                {state === 'done' ? <Icon size={11}><path d="m4 12 5 5L20 6" /></Icon> : index + 1}
              </span>
              <span className={`flex-1 ${state === 'active' ? 'font-bold' : ''}`}>{step.title}</span>
              <span className="font-mono text-[11px] text-text-muted">
                {state === 'active' ? 'berjalan' : skipped ? 'sudah siap' : state === 'done' ? 'selesai' : 'menunggu'}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" data-testid="loader-why" className="link" onClick={() => useExplainer.getState().setOpen(true)}>
          {cold ? 'Kenapa lama?' : 'Cara kerjanya'}
        </button>
        <button type="button" className="link" onClick={() => useView.getState().setResultsTab('log')}>Lihat log</button>
        <button type="button" data-testid="loader-cancel" className="link ml-auto text-danger-ink" onClick={() => useScenario.getState().cancel()}>Batal</button>
      </div>
    </section>
  );
}
