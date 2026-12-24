import { useProcessLog } from '../state/process-log';
import { useScenario } from '../state/scenario';
import { Icon, LogoMark } from './kit';
import { useExplainer } from './WasmExplainer';

const REPOSITORY = 'https://github.com/dhanyyudi/valhalla-route-id';

/** Name, coverage, what the WASM engine is doing, and where to read more. */
export function Header() {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b-2 border-border bg-surface px-4 desk:h-16 desk:px-5">
      <div className="flex min-w-0 items-center gap-3 desk:gap-3.5">
        <LogoMark />
        <h1 className="truncate font-display text-[18px] leading-6 font-extrabold tracking-[-0.02em]">Valhalla Route ID</h1>
        <span className="h-6 w-0.5 bg-border-soft max-desk:hidden" aria-hidden="true" />
        <span className="text-[15px] leading-5 font-bold max-desk:hidden">Route Playground</span>
        <span className="flex items-center gap-1.5 rounded-pill border-2 border-border bg-success px-2.5 py-0.5 font-mono text-[11px] leading-[18px] font-bold whitespace-nowrap text-success-ink max-[1359px]:hidden">
          <Icon size={12}><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></Icon>
          Wilayah: seluruh Indonesia
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-2 desk:gap-3">
        <EngineState />
        <a href={REPOSITORY} target="_blank" rel="noopener noreferrer" className="btn max-desk:hidden">GitHub</a>
        <button type="button" data-testid="open-explainer" className="btn btn-highlight btn-press" onClick={() => useExplainer.getState().setOpen(true)}>
          Cara kerjanya
        </button>
      </div>
    </header>
  );
}

function EngineState() {
  const session = useProcessLog(state => state.session);
  const routing = useScenario(state => state.status === 'routing');
  const text = routing
    ? 'sedang menghitung'
    : session.ready
      ? `siap, cache ${Math.round(session.decodedCacheBytes / 1024 / 1024).toLocaleString('id-ID')} MB`
      : 'belum dimuat';
  return (
    <p className="flex items-center gap-2 rounded-md border-2 border-border bg-highlight-soft px-3 py-1.5 text-[12px] leading-[18px] whitespace-nowrap text-text-body max-desk:hidden">
      <span className="font-mono font-bold text-text">Mesin WASM</span>
      {text}
    </p>
  );
}
