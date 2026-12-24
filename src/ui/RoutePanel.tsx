import { useEffect, useMemo, useState } from 'react';
import { CONTOUR_MINUTES, MIN_POINTS, type Mode } from '../core/analysis';
import { describeCrossings } from '../core/gage-crossing';
import { wibInstant, type GagePlan } from '../core/gage-request';
import type { PlateParity } from '../core/ganjil-genap';
import { fromRows, parseCsv } from '../core/point-files';
import { parsePointInput } from '../core/point-input';
import { NAME_MAX, STOP_MINUTES_MAX, isVia, type TimeMode, type Waypoint } from '../core/request-builder';
import {
  PROFILE_LABELS, PROFILE_OPTIONS, SLOW_PROFILES, centerIndex, resultMatchesStops, stopLimit, stopLimitText, useScenario, withPresetHour, type OptionControl,
} from '../state/scenario';
import { useView } from '../state/view';
import { formatDuration, formatLocalDateTime, stopLabel } from './format';
import { ImportPoints, importErrorText, type ImportDraft } from './ImportPoints';
import { Banner, Icon, Section, Switch } from './kit';
import { VehiclePicker } from './VehiclePicker';
import { shareUrl } from './share';
import { copyText, useToast } from './Toast';
import { useTimeline } from './useTimeline';

/** Preset hours offered under the time control, as agreed in the plan. */
const PRESETS = [6, 7, 12, 17];

const TIME_MODES: Array<{ value: TimeMode; label: string }> = [
  { value: 'now', label: 'Sekarang' },
  { value: 'depart', label: 'Berangkat pada' },
  { value: 'arrive', label: 'Tiba pada' },
];

/** A counter that changes at every wall-clock minute while `active`. */
function useMinuteTick(active: boolean): number {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => { setMinute(Math.floor(Date.now() / 60000)); schedule(); }, 60000 - (Date.now() % 60000) + 50);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [active]);
  return minute;
}

/** Elapsed whole seconds since `running` became true. */
function useElapsed(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) {
      setSeconds(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return seconds;
}

/** Everything that goes into a request: stops, vehicle, time, ganjil-genap and costing options. */
export function RoutePanel() {
  const mode = useScenario(state => state.mode);
  const profile = useScenario(state => state.profile);
  const timeMode = useScenario(state => state.timeMode);
  const departure = useScenario(state => state.departure);

  return (
    <aside
      data-testid="route-panel"
      aria-label="Atur rute"
      className="flex shrink-0 flex-col gap-5 bg-bg px-4 pt-3 max-desk:relative max-desk:z-10 max-desk:-mt-4 max-desk:rounded-t-[20px] desk:w-[360px] desk:overflow-y-auto desk:border-r-2 desk:px-5 desk:pt-5 border-border"
    >
      <div className="mx-auto h-[5px] w-11 rounded-pill bg-border-dashed desk:hidden" aria-hidden="true" />
      <ModeChoice mode={mode} />
      <Waypoints />
      {mode === 'isochrone' ? <Reach /> : null}
      <Profiles />
      {mode === 'route' ? (
        <>
          <TimeControl timeMode={timeMode} departure={departure} />
          <GanjilGenap />
        </>
      ) : null}
      <Options key={profile} profile={profile} />
      <Actions />
    </aside>
  );
}

const MODES: Array<{ mode: Mode; label: string; about: string }> = [
  { mode: 'route', label: 'Rute', about: 'Jalur dari titik A ke B lewat semua titik di antaranya.' },
  { mode: 'matrix', label: 'Matriks', about: 'Waktu dan jarak tempuh antara setiap pasangan titik. Jam berangkat dan ganjil-genap belum ikut dihitung.' },
  { mode: 'isochrone', label: 'Jangkauan', about: 'Area yang bisa dicapai dari satu titik dalam beberapa menit. Jam berangkat dan ganjil-genap belum ikut dihitung.' },
];

/** Name of the thing each mode calculates, as the run button and the messages use it. */
const MODE_NOUNS: Record<Mode, string> = { route: 'rute', matrix: 'matriks', isochrone: 'jangkauan' };

function ModeChoice({ mode }: { mode: Mode }) {
  const routing = useScenario(state => state.status === 'routing');
  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label="Yang dihitung" className="grid grid-cols-3 gap-1 rounded-md border-2 border-border bg-surface p-1">
        {MODES.map(choice => (
          <button
            key={choice.mode}
            type="button"
            data-testid={`mode-${choice.mode}`}
            aria-pressed={choice.mode === mode}
            className="segment text-[13px] disabled:opacity-60"
            disabled={routing}
            onClick={() => useScenario.getState().setMode(choice.mode)}
          >
            {choice.label}
          </button>
        ))}
      </div>
      <p className="text-[12px] leading-[17px] text-text-muted">{MODES.find(choice => choice.mode === mode)?.about}</p>
    </div>
  );
}

/** The two inputs only an isochrone has: where it starts and how far it goes. */
function Reach() {
  const waypoints = useScenario(state => state.waypoints);
  const contours = useScenario(state => state.contours);
  const center = useScenario(centerIndex);
  return (
    <Section title="Jangkauan" testId="reach-block">
      <label className="flex flex-col gap-1 text-[13px] leading-[18px]">
        Dihitung dari
        <select
          data-testid="reach-center"
          className="field w-full"
          value={center}
          disabled={waypoints.length === 0}
          onChange={event => useScenario.getState().setCenter(Number(event.target.value))}
        >
          {waypoints.length === 0 ? <option value={0}>Belum ada titik</option> : null}
          {waypoints.map((point, index) => (
            <option key={index} value={index}>Titik {stopLabel(index, waypoints.length)}{point.label ? ` · ${point.label}` : ''}</option>
          ))}
        </select>
      </label>
      {/* Several can be chosen, which a native select only offers as an always-open list. */}
      <div className="flex flex-col gap-1 text-[13px] leading-[18px]">
        <span id="reach-label">Waktu tempuh</span>
        <details className="group rounded-md border-2 border-border bg-surface">
          <summary
            data-testid="contour-summary"
            aria-describedby="reach-label"
            className="flex list-none items-center justify-between gap-3 rounded-md px-2.5 py-[7px] text-[14px] leading-5 max-desk:min-h-11 max-desk:text-[16px] [&::-webkit-details-marker]:hidden"
          >
            {contours.join(', ')} menit
            <span className="transition-transform group-open:rotate-180"><Icon size={12}><path d="m5 9 7 7 7-7" /></Icon></span>
          </summary>
          <div role="group" aria-labelledby="reach-label" className="border-t-2 border-surface-sunken p-1">
            {CONTOUR_MINUTES.map(minutes => {
              const chosen = contours.includes(minutes);
              return (
                <label key={minutes} className="flex items-center gap-2.5 rounded-sm px-1.5 py-1 text-[14px] leading-5 hover:bg-surface-sunken max-desk:min-h-11">
                  <input
                    type="checkbox"
                    data-testid={`contour-${minutes}`}
                    className="size-4 accent-text"
                    checked={chosen}
                    // One must stay: a request without contours has nothing to answer.
                    disabled={chosen && contours.length === 1}
                    onChange={() => useScenario.getState().toggleContour(minutes)}
                  />
                  {minutes} menit
                </label>
              );
            })}
          </div>
        </details>
      </div>
    </Section>
  );
}

/** The one primary button of the screen, pinned to the bottom of the panel on a desktop. */
function Actions() {
  const waypoints = useScenario(state => state.waypoints);
  const mode = useScenario(state => state.mode);
  const status = useScenario(state => state.status);
  const routing = status === 'routing';
  const elapsed = useElapsed(routing);
  const short = waypoints.length < MIN_POINTS[mode];

  const run = () => {
    void useScenario.getState().run();
    // Below the three-column width the progress card is under this panel, often off screen.
    if (matchMedia('(width < 1200px)').matches) {
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.querySelector('[data-testid="results-panel"]')?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    }
  };

  return (
    <div className="sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col gap-2.5 border-t-2 border-border bg-bg px-4 py-4 desk:-mx-5 desk:px-5">
      <div className="flex gap-2.5">
        <button type="button" data-testid="run" className="btn btn-primary btn-press btn-run flex-1" disabled={short || routing} onClick={run}>
          {routing ? `Menghitung… ${formatDuration(elapsed)}` : `Hitung ${MODE_NOUNS[mode]}`}
          {routing ? null : <kbd className="font-mono text-[11px] font-normal max-desk:hidden">⌘ Enter</kbd>}
        </button>
        {routing ? (
          <button type="button" data-testid="cancel" className="btn btn-danger btn-press btn-run" onClick={() => useScenario.getState().cancel()}>
            Batal
          </button>
        ) : null}
      </div>
      <div className="flex items-baseline justify-between gap-3 text-[12px] leading-[17px] text-text-muted">
        <span>{short ? `Perlu minimal ${MIN_POINTS[mode] === 1 ? 'satu' : 'dua'} titik.` : 'Dihitung di browser ini.'}</span>
        <button
          type="button"
          data-testid="copy-url"
          title="Tautan ini menyimpan semua titik dan pengaturan rute"
          className="link shrink-0 text-text disabled:text-text-muted"
          disabled={waypoints.length === 0}
          onClick={() => void copyText(shareUrl(), 'Tautan rute')}
        >
          Salin tautan
        </button>
      </div>
    </div>
  );
}

const STOP_BADGE = {
  start: 'border-surface bg-text text-surface shadow-[0_0_0_2px_#1C1C1E]',
  via: 'border-border bg-surface',
  end: 'border-border bg-highlight',
};

function Waypoints() {
  const [text, setText] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [draft, setDraft] = useState<ImportDraft | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const waypoints = useScenario(state => state.waypoints);
  const mode = useScenario(state => state.mode);
  const profile = useScenario(state => state.profile);
  const routing = useScenario(state => state.status === 'routing');
  const timeline = useTimeline();
  const stopsMatch = useScenario(state => state.mode === 'route' && resultMatchesStops(state));
  // Clocks belong to the route on screen: once a stop is added, moved or removed they no longer apply.
  const clockAt = (index: number) => (timeline && stopsMatch ? timeline.times[timeline.stops.indexOf(index)]?.clock : undefined);
  const count = waypoints.length;
  const limit = stopLimit(profile);

  /** Cells copied from a spreadsheet arrive as several lines; one line stays a plain coordinate. */
  const pasteRows = (event: React.ClipboardEvent) => {
    const pasted = event.clipboardData.getData('text');
    if (pasted.split(/\r?\n/).filter(line => line.trim()).length < 2) return;
    event.preventDefault();
    try {
      const found = fromRows(parseCsv(pasted));
      if (found.points.length === 0) throw new Error('no points');
      setDraft({ found, from: 'teks yang ditempel' });
      setMessage(null);
    } catch (error) {
      setMessage(error instanceof Error && error.message === 'columns' ? importErrorText(error) : 'Tidak ada koordinat yang bisa dibaca di teks itu.');
    }
  };

  const optimize = async () => {
    const outcome = await useScenario.getState().optimizeOrder();
    if (outcome === 'changed') useToast.getState().show('Urutan titik diubah ke yang paling cepat.');
    if (outcome === 'same') useToast.getState().show('Urutan titik sekarang sudah yang paling cepat.');
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parsePointInput(text);
    if (!parsed.ok) {
      setMessage(parsed.message);
      return;
    }
    if (!useScenario.getState().addWaypoint(parsed.point)) {
      setMessage(stopLimitText(useScenario.getState().profile));
      return;
    }
    setText('');
    setMessage(null);
  };

  return (
    <Section
      title={count > 0 ? `Titik · ${count} dari ${limit}` : 'Titik'}
      action={count > 0 ? (
        <span className="flex shrink-0 gap-3">
          <button type="button" className="link text-[12px]" disabled={count < 2} onClick={() => { setEditing(null); useScenario.getState().reverseWaypoints(); }}>Balik arah</button>
          <button type="button" data-testid="clear-waypoints" className="link text-[12px]" onClick={() => { setEditing(null); useScenario.getState().clearWaypoints(); }}>Hapus semua</button>
        </span>
      ) : null}
    >
      {count > 0 ? (
        <ol className="flex flex-col gap-2">
          {waypoints.map((point, index) => {
            const label = stopLabel(index, count);
            const role = index === 0 ? 'start' : index === count - 1 ? 'end' : 'via';
            const pass = isVia(waypoints, index);
            const clock = clockAt(index);
            const open = editing === index;
            const place = role === 'start' ? 'Titik awal' : role === 'end' ? 'Tujuan' : `Titik ${label}`;
            return (
              // By position: an edited coordinate must not close the editor it was typed in.
              <li key={index} className="rounded-md border-2 border-border bg-surface">
                <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-2.5">
                  <span className={`flex size-6 shrink-0 items-center justify-center rounded-pill border-2 text-[11px] font-bold ${pass ? 'border-dashed' : ''} ${STOP_BADGE[role]}`}>{label}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[14px] leading-[18px] font-bold" title={point.label}>
                      {point.label ?? place}
                      {point.label === undefined && role === 'via' ? <span className="font-normal text-text-muted"> · {pass ? 'lewat' : 'singgah'}</span> : null}
                    </span>
                    <span className="truncate font-mono text-[11px] leading-4 text-text-muted">
                      {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end font-mono text-[12px] leading-4">
                    {clock ? (
                      <span data-testid={`waypoint-clock-${index}`} className="font-bold" title={index === 0 ? 'Waktu berangkat' : 'Perkiraan tiba'}>{clock}</span>
                    ) : null}
                    {role === 'via' && !pass && point.stopMinutes ? <span className="text-[11px] text-text-muted" title="Waktu berhenti">+{point.stopMinutes} mnt</span> : null}
                  </span>
                  <button
                    type="button"
                    aria-label={`Ubah titik ${label}`}
                    aria-expanded={open}
                    data-testid={`edit-waypoint-${index}`}
                    className="link shrink-0 text-[12px] desk:min-h-8"
                    onClick={() => setEditing(open ? null : index)}
                  >
                    {open ? 'Tutup' : 'Ubah'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Hapus titik ${label}`}
                    data-testid={`remove-waypoint-${index}`}
                    className="flex size-8 shrink-0 items-center justify-center rounded-sm font-mono text-[16px] text-text-muted hover:bg-surface-sunken hover:text-text max-desk:size-11"
                    onClick={() => { setEditing(null); useScenario.getState().removeWaypoint(index); }}
                  >
                    ×
                  </button>
                </div>
                {open ? <WaypointEditor point={point} index={index} count={count} mode={mode} onMoved={setEditing} /> : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="rounded-md border-2 border-dashed border-border-dashed px-3 py-2.5 text-[13px] leading-[19px] text-text-muted">
          {mode === 'isochrone' ? 'Klik peta untuk menaruh titik pusat jangkauannya.' : 'Klik peta untuk menaruh titik awal, lalu klik lagi untuk tujuan.'}
        </p>
      )}
      {mode === 'route' && count >= 4 ? (
        <button
          type="button"
          data-testid="optimize-order"
          title="Titik awal dan tujuan tidak berpindah"
          className="btn btn-sm self-start"
          disabled={routing || count > limit}
          onClick={() => void optimize()}
        >
          Optimalkan urutan
        </button>
      ) : null}

      <form className="flex flex-wrap gap-x-2 gap-y-1" onSubmit={submit}>
        <label htmlFor="paste-point" className="w-full text-[13px] leading-[18px]">Koordinat atau tautan Google Maps</label>
        <input
          id="paste-point"
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? 'paste-message' : undefined}
          data-testid="paste-input"
          className="field flex-1"
          placeholder="mis. -6.1754, 106.8272"
          value={text}
          onChange={event => { setText(event.target.value); setMessage(null); }}
          onPaste={pasteRows}
        />
        <button type="submit" data-testid="paste-add" className="btn">Tambah</button>
      </form>
      {message ? <p id="paste-message" role="alert" className="text-[13px] leading-[18px] font-semibold text-danger-ink">{message}</p> : null}
      <ImportPoints draft={draft} onDraft={setDraft} />
      {count > 0 ? (
        <p className="text-[12px] leading-[17px] text-text-muted">
          Seret titik di peta untuk memindahkannya<span className="max-desk:hidden">, atau klik kanan untuk menghapusnya</span>.
        </p>
      ) : null}
    </Section>
  );
}

const coordinateText = (point: Waypoint) => `${point.lat}, ${point.lng}`;

/** Name, coordinates and stop of one point. Every field is saved as it is typed or left. */
function WaypointEditor({ point, index, count, mode, onMoved }: { point: Waypoint; index: number; count: number; mode: Mode; onMoved: (index: number) => void }) {
  const [place, setPlace] = useState(coordinateText(point));
  const [message, setMessage] = useState<string | null>(null);
  const { editWaypoint, moveWaypoint, shiftWaypoint } = useScenario.getState();
  const between = index > 0 && index < count - 1;
  const pass = between && point.via === true;

  // The marker can be dragged while this is open, and moving the point swaps which one is edited.
  useEffect(() => {
    setPlace(coordinateText(point));
    setMessage(null);
  }, [point.lat, point.lng]);

  const savePlace = () => {
    if (place.trim() === coordinateText(point)) return;
    const parsed = parsePointInput(place);
    setMessage(parsed.ok ? null : parsed.message);
    if (parsed.ok) moveWaypoint(index, parsed.point);
  };
  const shift = (by: -1 | 1) => {
    shiftWaypoint(index, by);
    onMoved(index + by);
  };

  return (
    <div data-testid={`waypoint-editor-${index}`} className="flex flex-col gap-2.5 border-t-2 border-surface-sunken px-2.5 py-2.5">
      <label className="flex flex-col gap-1 text-[13px] leading-[18px]">
        Nama
        <input
          data-testid="edit-name"
          className="field w-full"
          maxLength={NAME_MAX}
          placeholder="mis. Gudang Cakung"
          value={point.label ?? ''}
          onChange={event => editWaypoint(index, { label: event.target.value || undefined })}
        />
      </label>
      <label className="flex flex-col gap-1 text-[13px] leading-[18px]">
        Koordinat
        <input
          data-testid="edit-place"
          className="field w-full font-mono"
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? `edit-message-${index}` : undefined}
          value={place}
          onChange={event => setPlace(event.target.value)}
          onBlur={savePlace}
          onKeyDown={event => { if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) savePlace(); }}
        />
      </label>
      {message ? <p id={`edit-message-${index}`} role="alert" className="text-[12px] leading-[17px] font-semibold text-danger-ink">{message}</p> : null}
      {between && mode === 'route' ? (
        <>
          <Switch label="Hanya lewat, tidak berhenti" testId="edit-via" checked={pass} onChange={via => editWaypoint(index, { via: via || undefined })} />
          {pass ? null : (
            <label className="flex items-center justify-between gap-3 text-[14px] leading-5">
              <span>Waktu berhenti <span className="text-text-muted">(menit)</span></span>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                max={STOP_MINUTES_MAX}
                data-testid="edit-minutes"
                className="field w-20"
                placeholder="0"
                value={point.stopMinutes ?? ''}
                onChange={event => editWaypoint(index, { stopMinutes: Math.min(STOP_MINUTES_MAX, Math.max(0, Math.round(Number(event.target.value)))) || undefined })}
              />
            </label>
          )}
        </>
      ) : null}
      {count > 1 ? (
        <div className="flex gap-2">
          <button type="button" data-testid="edit-up" className="btn btn-sm flex-1" disabled={index === 0} onClick={() => shift(-1)}>Naik</button>
          <button type="button" data-testid="edit-down" className="btn btn-sm flex-1" disabled={index === count - 1} onClick={() => shift(1)}>Turun</button>
        </div>
      ) : null}
    </div>
  );
}

function Profiles() {
  const profile = useScenario(state => state.profile);
  return (
    <div className="flex flex-col gap-2">
      <VehiclePicker />
      {SLOW_PROFILES.includes(profile) ? (
        <Banner tone="warning" testId="route-warning">
          <p>
            <strong>Rute {PROFILE_LABELS[profile]} lambat dihitung di browser.</strong> Rute pendek pun bisa melewati batas waktu,
            sedangkan Mobil dan Motor jauh lebih cepat.
          </p>
        </Banner>
      ) : null}
    </div>
  );
}

/** One setting on one row: its name, and a native dropdown with the choices. */
function Choice<Value extends string>({ label, testId, value, choices, onChange }: {
  label: string;
  testId: string;
  value: Value;
  choices: Array<{ value: Value; label: string }>;
  onChange: (value: Value) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-[14px] leading-5 font-bold">
      <span>{label}</span>
      <select data-testid={testId} className="field w-44 max-desk:w-48" value={value} onChange={event => onChange(event.target.value as Value)}>
        {choices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
      </select>
    </label>
  );
}

function TimeControl({ timeMode, departure }: { timeMode: TimeMode; departure: string }) {
  // A cleared or half-typed `datetime-local` box must look wrong here, not only in the verdict
  // below: `planGageRequest` refuses to evaluate the rule without a readable time (M-6).
  const invalid = timeMode !== 'now' && wibInstant(departure) === null;
  const preset = PRESETS.find(hour => departure.endsWith(`T${String(hour).padStart(2, '0')}:00`));
  return (
    <div className="flex flex-col gap-2">
      <Choice label="Waktu" testId="time-select" value={timeMode} choices={TIME_MODES} onChange={value => useScenario.getState().setTime(value)} />
      {timeMode === 'now' ? null : (
        <div className="flex gap-2">
          <input
            type="datetime-local"
            aria-label={`${timeMode === 'arrive' ? 'Tanggal dan jam tiba' : 'Tanggal dan jam berangkat'}, jam setempat`}
            aria-invalid={invalid || undefined}
            data-testid="departure-input"
            className="field flex-1"
            value={departure}
            onChange={event => useScenario.getState().setTime(timeMode, event.target.value)}
          />
          <select
            aria-label="Jam cepat"
            data-testid="preset-select"
            className="field w-[92px] max-desk:w-28"
            value={preset ?? ''}
            onChange={event => useScenario.getState().setTime(timeMode, withPresetHour(departure, Number(event.target.value)))}
          >
            <option value="" disabled>Jam</option>
            {PRESETS.map(hour => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>)}
          </select>
        </div>
      )}
    </div>
  );
}

/** The three states the parity control offers, in the panel's own Indonesian. */
const PARITY_CHOICES: Array<{ value: PlateParity; label: string }> = [
  { value: 'odd', label: 'Ganjil' },
  { value: 'even', label: 'Genap' },
  { value: 'off', label: 'Nonaktif' },
];

/** Indonesian label and banner tone for each verdict the rule can return. */
const VERDICTS: Record<string, { text: string; tone: 'success' | 'neutral' | 'danger' }> = {
  exempt_profile: { text: 'Bebas ganjil-genap', tone: 'success' },
  inactive_time: { text: 'Tidak berlaku', tone: 'neutral' },
  allowed: { text: 'Boleh melintas', tone: 'success' },
  restricted: { text: 'Kena ganjil-genap', tone: 'danger' },
};

const clockHour = (hour: number, minute = 0) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

/** `1 ring (8,4 km dari batas 10 km per permintaan)`: how much of the per-request budget a plan uses. */
const ringBudget = (plan: GagePlan) =>
  `${plan.excludePolygons.length} ring (${(plan.perimeterMeters / 1000).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km dari batas 10 km per permintaan)`;

/** Which corridors a plan avoids whole, and which only in part because of the budget. */
function corridorNotes(plan: GagePlan): string {
  const whole = plan.excluded.map(corridor => corridor.name).join(', ');
  const partial = plan.partial.map(entry => `${entry.corridor.name} potongan ${entry.ringIndexes.map(index => index + 1).join('/')}`).join(', ');
  return `${whole ? ` Dihindari seluruhnya: ${whole}.` : ''}${partial ? ` Dihindari sebagian: ${partial}.` : ''}`;
}

/**
 * The ganjil-genap block: plate parity, the rule's verdict for the simulated time, what the request
 * is doing about it, and — after a route — which corridors the returned geometry still crosses.
 *
 * The verdict is derived from the scenario on every render (`gagePlan` is a bounding-box test over
 * 30 rings), so the status never contradicts the time control or the profile next to it.
 */
function GanjilGenap() {
  const plateParity = useScenario(state => state.plateParity);
  const profile = useScenario(state => state.profile);
  const timeMode = useScenario(state => state.timeMode);
  const departure = useScenario(state => state.departure);
  const waypoints = useScenario(state => state.waypoints);
  const result = useScenario(state => state.result);
  const gage = useScenario(state => state.gage);
  const crossings = useScenario(state => state.crossings);

  // Re-derived from the current controls rather than remembered, so changing the hour or the plate
  // updates the verdict immediately. `gagePlan()` reads `result` and `waypoints` through the store,
  // so both are dependencies: without `waypoints` the panel kept saying "Semua titik berada di luar
  // area Jakarta" while a Jakarta stop was being added, before the first route existed.
  // A "Sekarang" verdict is a function of the wall clock, so it has to move with it: without the
  // tick the panel kept "Tidak berlaku · 05:58 WIB" past 06:00 while `run()` sent the rings.
  const minute = useMinuteTick(timeMode === 'now' && plateParity !== 'off');
  const plan = useMemo(
    () => useScenario.getState().gagePlan(),
    [plateParity, profile, timeMode, departure, waypoints, result, minute],
  );

  // Distinct corridors the request asked to avoid — `excluded` and `partial` never name the same
  // corridor, so the sum is the corridor count the sentence interpolates, not a ring count.
  const avoidedCorridors = plan.excluded.length + plan.partial.length;
  const { evaluation } = plan;
  const verdict = evaluation ? VERDICTS[evaluation.status] ?? { text: evaluation.status, tone: 'neutral' as const } : { text: 'Waktu belum lengkap', tone: 'danger' as const };
  return (
    <Section title="Ganjil-genap Jakarta" testId="gage-block">
      <Choice label="Pelat" testId="parity-select" value={plateParity} choices={PARITY_CHOICES} onChange={value => useScenario.getState().setPlateParity(value)} />

      <Banner tone={verdict.tone}>
        <p data-testid="gage-status">
          <strong>{verdict.text}</strong>
          {evaluation ? ` · ${formatLocalDateTime(`${evaluation.parts.isoDate}T${clockHour(evaluation.parts.hour, evaluation.parts.minute)}`)} WIB` : ''}
          {evaluation?.window ? ` · sesi ${evaluation.window.label.toLowerCase()} ${clockHour(evaluation.window.startHour)}-${clockHour(evaluation.window.endHour)}` : ''}
        </p>
        <p data-testid="gage-reason" role={plan.refusal ? 'alert' : undefined}>{evaluation?.reason ?? plan.refusal ?? ''}</p>
      </Banner>

      <div className="flex flex-col gap-1 text-[12px] leading-[17px] text-text-muted">
        {plan.restricted ? (
          <p data-testid="gage-request">
            {result ? 'Perkiraan bila rute ini dijalankan ulang' : 'Perkiraan permintaan'}: exclude_polygons {ringBudget(plan)}.{corridorNotes(plan)}
          </p>
        ) : (
          <p data-testid="gage-request">Permintaan tidak membawa exclude_polygons.</p>
        )}

        {/*
          What the last run actually sent, which is not always what the line above says: before the
          first route the plan is built from the waypoints, and after it from the route geometry, so a
          second run of the same scenario can legitimately carry different rings. Showing only the
          recomputed plan let the panel name Jl. Sudirman for a ring that belonged to Jl. Rasuna Said.
        */}
        {gage && gage.excludePolygons.length > 0 ? (
          <p data-testid="gage-sent">
            Dikirim pada rute terakhir: {ringBudget(gage)}.{corridorNotes(gage)}
          </p>
        ) : null}

        {result && crossings ? (
          <p data-testid="gage-crossing" className="font-semibold text-text">{describeCrossings(crossings, avoidedCorridors)}</p>
        ) : null}
      </div>
    </Section>
  );
}

function Options({ profile }: { profile: keyof typeof PROFILE_OPTIONS }) {
  const autoRoute = useView(state => state.autoRoute);
  const mode = useScenario(state => state.mode);
  return (
    <Section title={`Opsi · ${PROFILE_LABELS[profile]}`}>
      <div className="flex flex-col gap-2.5 pb-1">
        {PROFILE_OPTIONS[profile].map(control => <OptionRow key={control.key} control={control} />)}
        {mode === 'route' ? (
          <Switch
            label="Hitung ulang saat titik digeser"
            testId="toggle-auto-route"
            checked={autoRoute}
            onChange={checked => useView.getState().setAutoRoute(checked)}
          />
        ) : null}
      </div>
    </Section>
  );
}

function OptionRow({ control }: { control: OptionControl }) {
  if (control.kind === 'preference') return <PreferenceOption control={control} />;
  if (control.kind === 'boolean') return <BooleanOption control={control} />;
  return <NumberOption control={control} />;
}

function PreferenceOption({ control }: { control: OptionControl }) {
  const value = useScenario(state => state.options[control.key]);
  return (
    <label className="flex items-center justify-between gap-3 text-[14px] leading-5">
      <span>{control.label}</span>
      <select
        data-testid={`option-${control.key}`}
        className={`field w-28 rounded-sm px-1.5 py-1 text-[13px] max-desk:w-32 max-desk:text-[16px] ${value === undefined ? '' : 'bg-highlight-soft font-bold'}`}
        value={value === undefined ? '' : String(value)}
        onChange={event => useScenario.getState().setOption(control.key, event.target.value === '' ? undefined : Number(event.target.value))}
      >
        <option value="">Bawaan</option>
        <option value="0">Hindari</option>
        <option value="1">Utamakan</option>
      </select>
    </label>
  );
}

function BooleanOption({ control }: { control: OptionControl }) {
  const value = useScenario(state => state.options[control.key]);
  return (
    <Switch
      label={control.label}
      testId={`option-${control.key}`}
      checked={value === true}
      onChange={checked => useScenario.getState().setOption(control.key, checked ? true : undefined)}
    />
  );
}

function NumberOption({ control }: { control: OptionControl }) {
  const value = useScenario(state => state.options[control.key]);
  const [text, setText] = useState(value === undefined ? '' : String(value));
  return (
    <label className="flex items-center justify-between gap-3 text-[14px] leading-5">
      <span>{control.label}{control.unit ? <span className="text-text-muted"> ({control.unit})</span> : null}</span>
      <input
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        data-testid={`option-${control.key}`}
        className="field w-28 rounded-sm px-2 py-1 text-[13px] max-desk:w-32 max-desk:text-[16px]"
        placeholder={control.placeholder ?? ''}
        value={text}
        onChange={event => {
          const next = event.target.value;
          setText(next);
          const parsed = Number(next);
          useScenario.getState().setOption(control.key, next.trim() === '' || !Number.isFinite(parsed) || parsed <= 0 ? undefined : parsed);
        }}
      />
    </label>
  );
}
