import { useEffect, useRef, useState } from 'react';
import { EXAMPLE_CSV, IMPORT_ACCEPT, ImportError, readPointFile, type ImportCode, type ImportedPoints } from '../core/point-files';
import { STOP_MINUTES_MAX, type Waypoint } from '../core/request-builder';
import { PROFILE_LABELS, stopLimit, useScenario } from '../state/scenario';
import { useView } from '../state/view';
import { saveFile } from './share';
import { useToast } from './Toast';

/** Points that were read but are not in the list yet. */
export interface ImportDraft {
  found: ImportedPoints;
  /** File name, or what the rows came from. */
  from: string;
}

const PREVIEW_ROWS = 4;

const ERRORS: Record<ImportCode, string> = {
  type: 'Format file ini belum didukung. Pakai CSV, XLSX, GeoJSON, KML, KMZ, atau GPX.',
  size: 'File terlalu besar. Batasnya 5 MB.',
  columns: 'Kolom koordinat tidak ditemukan. Beri judul kolom lat dan lon di baris pertama, seperti di contoh CSV.',
  empty: 'Tidak ada titik yang bisa dibaca di file ini. Koordinatnya harus dalam derajat, misalnya -6.1754 dan 106.8272.',
  broken: 'File ini tidak bisa dibuka. Coba simpan ulang, lalu impor lagi.',
};

/** Words for any failure of the readers in `src/core/point-files.ts`. */
export const importErrorText = (error: unknown): string => ERRORS[error instanceof ImportError ? error.code : 'broken'];

/** The import button, and the preview that asks what to do with the points of a file. */
export function ImportPoints({ draft, onDraft }: { draft: ImportDraft | null; onDraft: (draft: ImportDraft | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  const read = async (file: File) => {
    setError(null);
    setReading(true);
    try {
      onDraft({ found: await readPointFile(file), from: file.name });
    } catch (failure) {
      onDraft(null);
      setError(importErrorText(failure));
    } finally {
      setReading(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="button" data-testid="import-open" className="btn btn-sm" disabled={reading} onClick={() => input.current?.click()}>
          {reading ? 'Membaca file…' : 'Impor dari file'}
        </button>
        <button type="button" data-testid="import-example" className="link text-[12px]" onClick={() => saveFile('contoh-titik.csv', 'text/csv', EXAMPLE_CSV)}>
          Unduh contoh CSV
        </button>
        <input
          ref={input}
          type="file"
          accept={IMPORT_ACCEPT}
          aria-label="Pilih file titik"
          data-testid="import-file"
          className="hidden"
          onChange={event => {
            const file = event.target.files?.[0];
            // Cleared, so choosing the same file again after fixing it is a change too.
            event.target.value = '';
            if (file) void read(file);
          }}
        />
      </div>
      {error ? <p role="alert" data-testid="import-error" className="text-[13px] leading-[18px] font-semibold text-danger-ink">{error}</p> : null}
      {draft ? <Preview key={draft.from} draft={draft} onClose={() => onDraft(null)} /> : (
        <p className="text-[12px] leading-[17px] text-text-muted">
          CSV, XLSX, GeoJSON, KML, KMZ, atau GPX. File dibaca di browser ini dan tidak diunggah.
        </p>
      )}
    </div>
  );
}

type StopChoice = 'file' | 'same' | 'none';

function Preview({ draft, onClose }: { draft: ImportDraft; onClose: () => void }) {
  const { found, from } = draft;
  const { points } = found;
  const listed = useScenario(state => state.waypoints.length);
  const profile = useScenario(state => state.profile);
  const [choice, setChoice] = useState<StopChoice>(found.hasStops ? 'file' : 'none');
  const [minutes, setMinutes] = useState('10');
  const card = useRef<HTMLDivElement>(null);
  const limit = stopLimit(profile);
  const same = Math.round(Number(minutes));
  const valid = choice !== 'same' || (minutes.trim() !== '' && same >= 0 && same <= STOP_MINUTES_MAX);

  // The card opens after a file dialog or a paste: move there, so a keyboard continues from it.
  useEffect(() => card.current?.focus(), []);

  const take = (replace: boolean) => {
    const ready = points.map((point): Waypoint => {
      const { stopMinutes, ...place } = point;
      const stop = choice === 'file' ? stopMinutes : choice === 'same' ? same : undefined;
      return stop ? { ...place, stopMinutes: stop } : place;
    });
    const dropped = useScenario.getState().importWaypoints(ready, replace);
    useView.getState().requestFit();
    useToast.getState().show(
      dropped > 0
        ? `${ready.length - dropped} titik masuk ke daftar. ${dropped} titik terakhir tidak ikut karena ${PROFILE_LABELS[profile]} dibatasi ${limit} titik.`
        : `${ready.length} titik masuk ke daftar.`,
    );
    onClose();
  };

  return (
    <div
      ref={card}
      tabIndex={-1}
      role="group"
      aria-labelledby="import-title"
      data-testid="import-preview"
      className="card enter flex flex-col gap-3 p-3"
      onKeyDown={event => { if (event.key === 'Escape') onClose(); }}
    >
      <p id="import-title" className="text-[14px] leading-[19px] font-bold break-words">{points.length} titik terbaca dari {from}</p>
      <ol className="flex flex-col gap-1">
        {points.slice(0, PREVIEW_ROWS).map((point, index) => (
          <li key={index} className="flex items-baseline justify-between gap-3 text-[13px] leading-[18px]">
            <span className="min-w-0 truncate">{point.label ?? `Titik ${index + 1}`}</span>
            <span className="shrink-0 font-mono text-[11px] text-text-muted">{point.lat.toFixed(5)}, {point.lng.toFixed(5)}</span>
          </li>
        ))}
        {points.length > PREVIEW_ROWS ? <li className="text-[12px] leading-[17px] text-text-muted">dan {points.length - PREVIEW_ROWS} titik lagi</li> : null}
      </ol>

      {found.badRows > 0 || found.otherShapes > 0 || points.length > limit ? (
        <div className="flex flex-col gap-1 rounded-sm bg-highlight-soft px-2.5 py-2 text-[12px] leading-[17px] text-text-body">
          {found.badRows > 0 ? <p>{found.badRows} baris dilewati karena koordinatnya tidak terbaca.</p> : null}
          {found.otherShapes > 0 ? <p>{found.otherShapes} garis atau area dilewati karena hanya titik yang dipakai.</p> : null}
          {points.length > limit ? <p>{PROFILE_LABELS[profile]} dibatasi {limit} titik, jadi {points.length - limit} titik terakhir di file ini tidak ikut.</p> : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-[13px] leading-[18px]">
          Waktu berhenti di tiap titik
          <select data-testid="import-stops" className="field w-full" value={choice} onChange={event => setChoice(event.target.value as StopChoice)}>
            {found.hasStops ? <option value="file">Sesuai isi file</option> : null}
            <option value="same">Sama di semua titik</option>
            <option value="none">Tanpa waktu berhenti</option>
          </select>
        </label>
        {choice === 'same' ? (
          <label className="flex w-20 flex-col gap-1 text-[13px] leading-[18px]">
            Menit
            <input
              type="number"
              inputMode="numeric"
              min="0"
              max={STOP_MINUTES_MAX}
              data-testid="import-minutes"
              className="field w-full"
              aria-invalid={!valid || undefined}
              value={minutes}
              onChange={event => setMinutes(event.target.value)}
            />
          </label>
        ) : null}
      </div>
      {valid ? null : <p role="alert" className="text-[12px] leading-[17px] font-semibold text-danger-ink">Isi antara 0 dan {STOP_MINUTES_MAX} menit.</p>}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" data-testid="import-replace" className="btn btn-sm btn-primary" disabled={!valid} onClick={() => take(true)}>
          {listed > 0 ? 'Ganti semua titik' : 'Pakai titik ini'}
        </button>
        {listed > 0 ? <button type="button" data-testid="import-add" className="btn btn-sm" disabled={!valid || listed >= limit} onClick={() => take(false)}>Tambahkan ke daftar</button> : null}
        <button type="button" data-testid="import-cancel" className="link" onClick={onClose}>Batal</button>
      </div>
    </div>
  );
}
