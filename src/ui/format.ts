/** Shown where no route has produced a value yet; the e2e specs wait for it to change. */
export const NO_VALUE = '-';

/** `Kam, 24 Des 2026, 07:00` from a zone-less `2026-12-24T07:00`, never shifted by the browser's zone. */
export function formatLocalDateTime(local: string): string {
  const day = new Date(`${local.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(day.getTime())) return local;
  const date = day.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return `${date}, ${local.slice(11, 16)}`;
}

/** `850 ms`, `2 mnt 23 dtk`: how long a calculation took. */
export function formatElapsed(milliseconds: number): string {
  return milliseconds < 1000 ? `${Math.round(milliseconds)} ms` : formatDuration(milliseconds / 1000);
}

/** `1 j 56 mnt 43 dtk`, from native's fractional seconds. */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  return [hours ? `${hours} j` : '', minutes ? `${minutes} mnt` : '', `${rest} dtk`].filter(Boolean).join(' ');
}

/** Kilometres with Indonesian thousands/decimal separators. */
export function formatKilometers(kilometers: number): string {
  return `${kilometers.toLocaleString('id-ID', { maximumFractionDigits: 3 })} km`;
}

/** `1,6 km`, `165 km`, `350 m`: the short form for cards, steps and map labels. */
export function formatShortKilometers(kilometers: number): string {
  if (kilometers < 1) return `${Math.round(kilometers * 1000)} m`;
  return `${kilometers.toLocaleString('id-ID', { maximumFractionDigits: kilometers < 100 ? 1 : 0 })} km`;
}

/** Name of stop `index` out of `count`: `A` for the first, `B` for the last, `1`, `2`, … between. */
export function stopLabel(index: number, count: number): string {
  if (index === 0) return 'A';
  return index === count - 1 ? 'B' : String(index);
}

/** Byte counts in the units the SDK reports them in, with the exact value kept. */
export function formatBytes(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return `${mb.toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB (${bytes.toLocaleString('id-ID')} B)`;
}

/** Speed readout, rounded to whole km/h. */
export function formatSpeed(kmh: number): string {
  return `${Math.round(kmh).toLocaleString('id-ID')} km/j`;
}

/** `9 mnt`, `1 j 05 mnt`, `45 dtk`: minute precision for tables and map labels. */
export function formatShortDuration(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 60) return `${total} dtk`;
  const minutes = Math.round(total / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} j ${String(minutes % 60).padStart(2, '0')} mnt` : `${minutes} mnt`;
}
