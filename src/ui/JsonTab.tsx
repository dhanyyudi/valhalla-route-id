import { useMemo } from 'react';
import { shownResult, useScenario } from '../state/scenario';
import { copyText } from './Toast';

/** Longest text put on screen; a long route answers with megabytes, which the copy button still has. */
const SHOWN_CHARACTERS = 20_000;

/**
 * The exact request of the current mode and native's exact answer.
 * @param visible - Whether the tab is open; a closed one does not turn a large answer into text.
 */
export function JsonTab({ visible }: { visible: boolean }) {
  const request = useScenario(state => state.requests[state.mode]);
  const response = useScenario(state => shownResult(state)?.native);
  if (!visible) return null;
  if (request === undefined) return <p className="py-6 text-center text-[14px] leading-5 text-text-muted">JSON permintaan dan jawabannya akan muncul setelah perhitungan pertama.</p>;
  return (
    <>
      <JsonBlock title="Permintaan" name="JSON permintaan" testId="json-request" value={request} />
      {response ? <JsonBlock title="Jawaban mesin" name="JSON jawaban" testId="json-response" value={response} /> : null}
    </>
  );
}

function JsonBlock({ title, name, testId, value }: { title: string; name: string; testId: string; value: unknown }) {
  const text = useMemo(() => JSON.stringify(value, null, 2), [value]);
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="label">{title}</h2>
        <button type="button" data-testid={`copy-${testId}`} className="link text-[12px]" onClick={() => void copyText(text, name)}>Salin</button>
      </div>
      <pre
        data-testid={testId}
        tabIndex={0}
        role="region"
        aria-label={title}
        className="max-h-[420px] overflow-auto rounded-[12px] border-2 border-border bg-surface-inverse p-3 font-mono text-[11px] leading-4 text-text-inverse"
      >
        {text.slice(0, SHOWN_CHARACTERS)}
      </pre>
      {text.length > SHOWN_CHARACTERS ? (
        <p className="text-[12px] leading-[17px] text-text-muted">
          Hanya {SHOWN_CHARACTERS.toLocaleString('id-ID')} dari {text.length.toLocaleString('id-ID')} karakter yang ditampilkan. Tombol Salin mengambil semuanya.
        </p>
      ) : null}
    </section>
  );
}
