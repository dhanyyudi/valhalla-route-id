import { useProcessLog } from '../state/process-log';
import { PROFILE_LABELS, shownResult, useScenario } from '../state/scenario';
import { NO_VALUE, formatBytes, formatDuration, formatKilometers } from './format';
import { copyText } from './Toast';

const requestOnScreen = () => {
  const { requests, mode } = useScenario.getState();
  return requests[mode] ?? null;
};

/**
 * The engine's own numbers for the result on screen: dataset identity, simulated time and what
 * native returned, unrounded. Every value is a measurement; a dash means none was produced yet.
 */
export function EngineReport({ geometryPoints }: { geometryPoints: number | null }) {
  const profile = useScenario(state => state.profile);
  const routing = useScenario(state => state.status === 'routing');
  const isRoute = useScenario(state => state.mode === 'route');
  const result = useScenario(shownResult);
  const ready = useProcessLog(state => state.session.ready);

  // A matrix or an isochrone answers without a trip, so the rows about one are left out.
  const trip = isRoute ? result?.native.trip : undefined;
  const summary = trip?.summary;
  const locations = (trip?.locations ?? []) as Array<{ date_time?: string; time_zone_name?: string }>;
  const simulated = locations[0]?.date_time;
  const zone = locations[0]?.time_zone_name;
  const loader = result?.diagnostics.loader;

  return (
    <section data-testid="engine-report" aria-label="Laporan mesin WASM" className="overflow-hidden rounded-[12px] border-2 border-border bg-surface-inverse font-mono text-[11px] leading-4 text-text-inverse">
      <header className="flex items-center justify-between gap-3 border-b-[1.5px] border-text-body px-3 py-2">
        <h2 className="font-bold tracking-[0.06em] text-[#B8B6BE]">MESIN WASM · {routing ? 'MENGHITUNG' : ready ? 'SIAP' : 'BELUM DIMUAT'}</h2>
        {result ? (
          <button
            type="button"
            data-testid="copy-request"
            className="font-bold text-highlight underline-offset-2 hover:underline focus-visible:outline-info max-desk:-my-2 max-desk:min-h-11"
            onClick={() => void copyText(JSON.stringify(requestOnScreen(), null, 2), 'JSON permintaan')}
          >
            Salin permintaan
          </button>
        ) : null}
      </header>
      <dl className="flex flex-col gap-1 px-3 py-2.5">
        <Readout label="rilis data" testId="status-release" value={result?.dataset.release ?? NO_VALUE} />
        <Readout label="kendaraan" testId="status-profile" value={PROFILE_LABELS[profile]} />
        {isRoute ? (
          <>
            <Readout label="waktu" testId="status-time" value={simulated ? `${simulated}${zone ? ` ${zone}` : ''}` : result ? 'sekarang' : NO_VALUE} />
            <Readout label="jarak" testId="status-distance" value={summary ? formatKilometers(summary.length) : NO_VALUE} />
            <Readout label="durasi" testId="status-duration" value={summary ? `${formatDuration(summary.time)} · ${summary.time.toLocaleString('id-ID', { maximumFractionDigits: 1 })} dtk` : NO_VALUE} />
            <Readout label="skor biaya" testId="status-cost" value={summary ? Math.round(Number(summary.cost ?? 0)).toLocaleString('id-ID') : NO_VALUE} />
          </>
        ) : null}
        <Readout label="data diunduh" testId="status-bytes" value={loader ? formatBytes(loader.bytes) : NO_VALUE} />
        {isRoute ? <Readout label="geometri" testId="status-geometry" value={geometryPoints === null ? NO_VALUE : `${geometryPoints.toLocaleString('id-ID')} titik`} /> : null}
      </dl>
    </section>
  );
}

function Readout({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-border-dashed">{label}</dt>
      <dd data-testid={testId} className="min-w-0 text-right break-words">{value}</dd>
    </div>
  );
}
