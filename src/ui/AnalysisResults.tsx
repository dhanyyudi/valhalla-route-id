import { isochroneBands, matrixCells, matrixCsv, type MatrixCell } from '../core/analysis';
import type { Waypoint } from '../core/request-builder';
import { bandColor } from '../map/isochrone-layer';
import { PROFILE_LABELS, useScenario, type Analysis } from '../state/scenario';
import { formatElapsed, formatShortDuration, formatShortKilometers, stopLabel } from './format';
import { saveFile } from './share';
import { copyText } from './Toast';

/** The summary tab of the two calculations next to a route. */

/** Vehicle and calculation time, the line under every result. */
function Facts({ analysis }: { analysis: Analysis }) {
  return (
    <p className="text-[12px] leading-[17px] text-text-muted">
      {PROFILE_LABELS[analysis.profile]} · selesai dihitung dalam {formatElapsed(analysis.result.diagnostics.routeMs)}{analysis.result.diagnostics.loader.tileDownloads > 0 ? ', termasuk mengunduh tile' : ''}.
    </p>
  );
}

const names = (points: Waypoint[]) => points.map((point, index) => point.label ?? stopLabel(index, points.length));

export function MatrixSummary() {
  const matrix = useScenario(state => state.matrix);
  if (!matrix) return null;
  const { waypoints } = matrix;
  const cells = matrixCells(matrix.result.native);
  const csv = () => matrixCsv(cells, names(waypoints));
  const missing = cells.flat().filter(cell => cell === null).length;
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <h2 className="label">Waktu dan jarak antartitik</h2>
        <div className="overflow-x-auto rounded-md border-2 border-border" tabIndex={0} role="region" aria-label="Tabel matriks">
          <table data-testid="matrix-table" className="w-full border-separate border-spacing-0 font-mono text-[11px] leading-4 whitespace-nowrap [&_td]:border-t-[1.5px] [&_td]:border-surface-sunken [&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2 [&_th]:py-1.5">
            <thead>
              <tr className="bg-bg text-right">
                <th scope="col" className="sticky left-0 bg-bg text-left font-normal text-text-muted">Dari \ ke</th>
                {waypoints.map((point, index) => <th key={index} scope="col" title={point.label}>{stopLabel(index, waypoints.length)}</th>)}
              </tr>
            </thead>
            <tbody>
              {cells.map((row, from) => (
                <tr key={from} data-testid={`matrix-row-${from}`} className="text-right">
                  <th scope="row" title={waypoints[from]?.label} className="sticky left-0 max-w-28 truncate border-t-[1.5px] border-r-[1.5px] border-surface-sunken bg-bg text-left">
                    {stopLabel(from, waypoints.length)}
                    {waypoints[from]?.label ? <span className="font-normal text-text-muted"> {waypoints[from].label}</span> : null}
                  </th>
                  {row.map((cell, to) => <td key={to}>{from === to ? <span className="text-text-muted">·</span> : <Pair cell={cell} />}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {missing > 0 ? <p className="text-[12px] leading-[17px] text-text-muted">{missing} pasangan kosong karena tidak ada jalan yang menyambungkannya.</p> : null}
        <Facts analysis={matrix} />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button type="button" data-testid="copy-matrix" className="link" onClick={() => void copyText(csv(), 'CSV matriks')}>Salin CSV</button>
        <button type="button" data-testid="download-matrix" className="link" onClick={() => saveFile('matriks.csv', 'text/csv', csv())}>Unduh CSV</button>
      </div>
    </>
  );
}

function Pair({ cell }: { cell: MatrixCell }) {
  if (!cell) return <span className="text-text-muted">tidak ada</span>;
  return (
    <>
      <span className="block font-bold">{formatShortDuration(cell.seconds)}</span>
      <span className="block text-text-muted">{formatShortKilometers(cell.km)}</span>
    </>
  );
}

export function IsochroneSummary() {
  const isochrone = useScenario(state => state.isochrone);
  if (!isochrone) return null;
  const bands = isochroneBands(isochrone.result.native);
  const geoJson = () => JSON.stringify(isochrone.result.native);
  const [center] = isochrone.waypoints;
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <h2 className="label">Area yang bisa dicapai</h2>
        <p className="text-[13px] leading-[18px] text-text-body">Dari {center.label ?? `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`}</p>
        <ul data-testid="isochrone-bands" className="overflow-hidden rounded-md border-2 border-border">
          {bands.map((band, index) => (
            <li key={band.minutes} className="flex items-center gap-3 border-t-[1.5px] border-surface-sunken px-3 py-2 first:border-t-0">
              <span aria-hidden="true" className="h-4 w-6 shrink-0 rounded-[4px] border-[1.5px] border-border" style={{ background: bandColor(index) }} />
              <span className="flex-1 text-[14px] leading-5 font-bold">{band.minutes} menit</span>
              <span className="font-mono text-[12px]">{band.areaKm2.toLocaleString('id-ID', { maximumFractionDigits: 1 })} km²</span>
            </li>
          ))}
        </ul>
        <Facts analysis={isochrone} />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button type="button" data-testid="copy-isochrone" className="link" onClick={() => void copyText(geoJson(), 'GeoJSON jangkauan')}>Salin GeoJSON</button>
        <button type="button" data-testid="download-isochrone" className="link" onClick={() => saveFile('jangkauan.geojson', 'application/geo+json', geoJson())}>Unduh GeoJSON</button>
      </div>
    </>
  );
}
