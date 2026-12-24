import { useEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { useProcessLog } from '../state/process-log';
import { useScenario } from '../state/scenario';
import { formatBytes } from './format';
import { Banner, Icon } from './kit';

/**
 * "What is Valhalla WASM?" — why the first route takes a while and what happens meanwhile.
 *
 * The figures quoted are this deployment's own measurements (README, `src/router/client.ts` and the
 * acceptance runs): a ~9.6 MiB engine, Jakarta tiles up to 46 MiB, roughly 200 MB of graph for
 * Jakarta → Bandung, and a 384 MiB tile cache. The live section reads the current session instead of
 * quoting anything.
 */

const SEEN_KEY = 'valhalla-route-id:explainer-seen';

interface ExplainerState {
  open: boolean;
  setOpen(open: boolean): void;
}

export const useExplainer = create<ExplainerState>(set => ({
  open: false,
  setOpen(open) {
    set({ open });
    if (open) markSeen();
  },
}));

function markSeen(): void {
  try { globalThis.localStorage?.setItem(SEEN_KEY, '1'); } catch { /* storage may be blocked */ }
}

function seenBefore(): boolean {
  try { return globalThis.localStorage?.getItem(SEEN_KEY) === '1'; } catch { return true; }
}

const STEPS: Array<{ title: string; body: string }> = [
  {
    title: 'Mesin diunduh',
    body: 'Ukuran mesin Valhalla sekitar 9,6 MB, atau 2,2 MB setelah dikompresi. Browser mengunduhnya sekali per sesi, lalu mengompilasinya di Web Worker.',
  },
  {
    title: 'Indeks graf dibaca',
    body: 'Data jalan Indonesia dibagi menjadi banyak tile, dan letak setiap tile dicatat di indeks. Karena itu, indeksnya dibaca lebih dulu sebelum ada data jalan yang diunduh.',
  },
  {
    title: 'Rute dicari',
    body: 'Jalurnya dicari dengan algoritma A*. Setiap kali pencarian masuk ke area baru, tile area itu diunduh, dan satu tile Jakarta saja bisa mencapai 46 MB.',
  },
  {
    title: 'Tile disimpan di memori',
    body: 'Tile yang sudah dibuka tetap disimpan, paling banyak 384 MB. Karena itu rute berikutnya di area yang sama biasanya selesai dalam hitungan detik.',
  },
];

/** The full explanation, as a dialog; below 1200px it rises from the bottom as a sheet. */
export function WasmExplainer() {
  const open = useExplainer(state => state.open);
  const session = useProcessLog(state => state.session);
  const status = useScenario(state => state.status);
  const panel = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') useExplainer.getState().setOpen(false);
      // The close button is the dialog's only control, so Tab stays on it.
      if (event.key === 'Tab') {
        event.preventDefault();
        close.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(28,28,30,0.4)] desk:items-center desk:p-6"
      onMouseDown={event => { if (event.target === event.currentTarget) useExplainer.getState().setOpen(false); }}
    >
      <section
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="explainer-title"
        data-testid="wasm-explainer"
        className="sheet flex max-h-[90dvh] w-full flex-col gap-5 overflow-y-auto rounded-t-[16px] border-2 border-border bg-surface p-5 text-[14px] leading-[21px] text-text-body desk:max-w-[680px] desk:rounded-[16px] desk:p-7 desk:shadow-[6px_6px_0_#1C1C1E]"
      >
        <header className="flex items-start justify-between gap-5">
          <h2 id="explainer-title" className="font-display text-[24px] leading-[30px] font-extrabold tracking-[-0.01em] text-text">Rute dihitung langsung di browsermu</h2>
          <button
            ref={close}
            type="button"
            aria-label="Tutup"
            data-testid="close-explainer"
            className="flex size-9 shrink-0 items-center justify-center max-desk:size-11 rounded-[8px] border-2 border-border text-text hover:bg-surface-sunken"
            onClick={() => useExplainer.getState().setOpen(false)}
          >
            <Icon size={14}><path d="M6 6l12 12M18 6 6 18" /></Icon>
          </button>
        </header>

        <p>
          Valhalla adalah mesin rute sumber terbuka yang biasanya dipasang di server. Di aplikasi ini Valhalla dikompilasi ke WebAssembly
          (WASM), sehingga perhitungannya berjalan di perangkatmu. Server hanya mengirim potongan data jalan, sedangkan titik yang kamu
          taruh atau impor dari file tidak dikirim ke server rute mana pun.
        </p>

        <Part title="Kenapa rute pertama lama?">
          <p>
            Browser harus mengunduh mesin dan data jalannya dulu. Untuk rute Jakarta ke Bandung, data yang dibaca sekitar 200 MB, dan pada
            koneksi yang padat satu tile besar bisa butuh lebih dari semenit.
          </p>
          <ol className="grid gap-2.5 sm:grid-cols-2">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex flex-col gap-1 rounded-[12px] border-2 border-border bg-bg p-3.5">
                <span className="flex items-center gap-2 font-bold text-text">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-pill border-2 border-border bg-highlight text-[11px]" aria-hidden="true">{index + 1}</span>
                  {step.title}
                </span>
                <span className="text-[13px] leading-[19px]">{step.body}</span>
              </li>
            ))}
          </ol>
        </Part>

        <Part title="Supaya rute berikutnya cepat">
          <ul className="flex list-disc flex-col gap-1 pl-5">
            <li>Biarkan tab ini terbuka, karena data di memori hilang saat halaman dimuat ulang.</li>
            <li>Kalau rute dibatalkan, data di memori ikut dihapus dan harus diunduh lagi.</li>
            <li>
              Pilih Mobil atau Motor jika memungkinkan, karena pencarian untuk Sepeda dan Jalan kaki melewati lebih banyak jalan dan bisa
              melebihi batas waktu.
            </li>
          </ul>
        </Part>

        <p data-testid="explainer-session" className="rounded-md bg-surface-inverse px-3.5 py-3 font-mono text-[11px] leading-4 text-text-inverse">
          {status === 'routing'
            ? 'Perhitungan sedang berjalan. Setiap tahap dan tile tercatat di tab Log WASM.'
            : session.ready
              ? `Mesin siap · cache tile ${formatBytes(session.decodedCacheBytes)} · heap WASM tertinggi ${formatBytes(session.heapHighWaterBytes)}`
              : 'Mesin belum dimuat. Browser akan mengunduhnya pada perhitungan pertama.'}
        </p>
      </section>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5">
      <h3 className="text-[16px] leading-[22px] font-bold text-text">{title}</h3>
      {children}
    </div>
  );
}

/** A small hint on the first visit, shown in the empty results panel until it is dismissed. */
export function WelcomeCard() {
  const [visible, setVisible] = useState(() => !seenBefore());
  if (!visible) return null;
  return (
    <Banner tone="info" testId="welcome-card">
      <p>
        <strong>Rute pertama akan lebih lama</strong> karena browser harus mengunduh mesin dan data jalannya dulu. Rute berikutnya di area
        yang sama jauh lebih cepat.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" data-testid="welcome-learn" className="btn btn-sm" onClick={() => { setVisible(false); useExplainer.getState().setOpen(true); }}>
          Cara kerjanya
        </button>
        <button type="button" data-testid="welcome-dismiss" className="link" onClick={() => { markSeen(); setVisible(false); }}>Tutup</button>
      </div>
    </Banner>
  );
}
