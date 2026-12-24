import { useEffect, useRef, useState } from 'react';
import { formatEntry, useProcessLog, type LogLevel } from '../state/process-log';
import { Switch } from './kit';
import { copyText } from './Toast';

/** The design's pastels, which all read on the ink background. */
const LEVEL_CLASS: Record<LogLevel, string> = {
  info: 'text-surface-sunken',
  phase: 'text-highlight',
  tile: 'text-info',
  ok: 'text-success',
  warn: 'text-highlight',
  error: 'text-danger',
};

const LEVEL_TAG: Record<LogLevel, string> = { info: 'info', phase: 'fase', tile: 'tile', ok: 'ok', warn: 'awas', error: 'galat' };

/**
 * The process log: every phase the Valhalla WASM worker reports, every graph tile it reads, and the
 * measurements the SDK returns with a route. Tile lines can be hidden, since a cold route reads
 * dozens of them.
 */
export function ProcessLog({ visible }: { visible: boolean }) {
  const entries = useProcessLog(state => state.entries);
  const running = useProcessLog(state => state.run !== null);
  const [showTiles, setShowTiles] = useState(true);
  const [follow, setFollow] = useState(true);
  const list = useRef<HTMLOListElement>(null);
  const shown = showTiles ? entries : entries.filter(entry => entry.level !== 'tile');

  // Keyed on the newest line, not the count: once the log is full the count stays at its cap and a
  // length-keyed effect stopped following new lines.
  const newest = shown.at(-1)?.id;
  useEffect(() => {
    if (visible && follow && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [newest, follow, visible]);

  return (
    <section data-testid="process-log" className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[12px] border-2 border-border bg-surface-inverse font-mono text-[11px] leading-4">
        <header className="flex shrink-0 items-center gap-3 border-b-[1.5px] border-text-body px-3 py-2">
          <h2 className="flex-1 font-bold tracking-[0.06em] text-[#B8B6BE]">LOG · {entries.length} BARIS</h2>
          {!follow ? <LogButton onClick={() => setFollow(true)}>Ke terbaru</LogButton> : null}
          <LogButton disabled={entries.length === 0} onClick={() => void copyText(entries.map(formatEntry).join('\n'), 'Log')}>Salin</LogButton>
          <LogButton disabled={entries.length === 0 || running} onClick={() => useProcessLog.getState().clear()}>Bersihkan</LogButton>
        </header>
        <ol
          ref={list}
          tabIndex={0}
          aria-label="Baris log"
          data-testid="log-entries"
          onScroll={event => {
            const element = event.currentTarget;
            setFollow(element.scrollHeight - element.scrollTop - element.clientHeight < 24);
          }}
          className="min-h-40 flex-1 overflow-y-auto px-3 py-2 -outline-offset-4 max-desk:max-h-[60dvh]"
        >
          {shown.length === 0 ? (
            <li className="text-[#B8B6BE]">Belum ada catatan. Proses mesin dan tile yang diunduh akan tercatat di sini saat rute dihitung.</li>
          ) : shown.map(entry => (
            <li key={entry.id} className={`py-0.5 break-words whitespace-pre-wrap ${LEVEL_CLASS[entry.level]}`}>
              <span className="text-border-dashed">
                {new Date(entry.at).toLocaleTimeString('id-ID', { hour12: false })}
                {entry.sinceRun === null ? '' : ` +${(entry.sinceRun / 1000).toFixed(2)}s`}
              </span>{' '}
              <span className="font-bold">{LEVEL_TAG[entry.level]}</span> {entry.text}
            </li>
          ))}
        </ol>
      </div>
      <Switch label="Tampilkan baris tile" checked={showTiles} onChange={setShowTiles} />
    </section>
  );
}

function LogButton({ children, disabled, onClick }: { children: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="max-desk:-my-2 max-desk:min-h-11 max-desk:px-1 font-bold text-highlight underline-offset-2 hover:underline focus-visible:outline-info disabled:text-border-dashed disabled:no-underline" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}
