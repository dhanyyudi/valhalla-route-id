import type { ReactNode } from 'react';
import { ACTIVE_COLOR, INACTIVE_COLOR } from '../map/gage-layer';
import { useScenario } from '../state/scenario';
import { useView, type LegLabelMode } from '../state/view';
import { Icon, Switch } from './kit';

/** The cards that float on the map. All of them change the drawing only, never a request. */

const LEG_LABEL_CHOICES: Array<{ value: LegLabelMode; label: string }> = [
  { value: 'eta', label: 'Durasi' },
  { value: 'speed', label: 'Kecepatan' },
  { value: 'all', label: 'Semua' },
  { value: 'off', label: 'Mati' },
];

/** Which figures the label of each leg shows. */
export function LegLabelControl() {
  const legLabels = useView(state => state.legLabels);
  return (
    <label className="map-card flex items-center pl-3 text-[13px] leading-[18px]" data-testid="view-controls">
      <span className="whitespace-nowrap text-text-body">Label segmen</span>
      {/* The card already draws the border. */}
      <select
        data-testid="leg-labels"
        className="field border-0 bg-transparent font-bold"
        value={legLabels}
        onChange={event => useView.getState().setLegLabels(event.target.value as LegLabelMode)}
      >
        {LEG_LABEL_CHOICES.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
      </select>
    </label>
  );
}

/** Zoom in, zoom out, and frame everything on the map. */
export function ZoomControl({ onZoomIn, onZoomOut, onFit }: { onZoomIn: () => void; onZoomOut: () => void; onFit: () => void }) {
  const hasStops = useScenario(state => state.waypoints.length > 0);
  return (
    <div className="map-card flex flex-col divide-y-2 divide-border overflow-hidden rounded-md" role="group" aria-label="Zoom peta">
      <ZoomButton label="Perbesar peta" onClick={onZoomIn}><path d="M12 5v14M5 12h14" /></ZoomButton>
      <ZoomButton label="Perkecil peta" onClick={onZoomOut}><path d="M5 12h14" /></ZoomButton>
      <ZoomButton label="Tampilkan seluruh rute" onClick={onFit} disabled={!hasStops}><circle cx="12" cy="12" r="4" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></ZoomButton>
    </div>
  );
}

function ZoomButton({ label, children, disabled, onClick }: { label: string; children: ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      className="flex size-[38px] max-desk:size-11 items-center justify-center -outline-offset-4 hover:bg-surface-sunken disabled:bg-surface-sunken disabled:text-border-dashed"
      onClick={onClick}
    >
      <Icon>{children}</Icon>
    </button>
  );
}

/** What the corridor colour on the map means right now, with a way to hide or find the area. */
export function GageLegend({ onZoomToGage }: { onZoomToGage: () => void }) {
  const showGage = useView(state => state.showGage);
  const gage = useScenario(state => state.gage);
  const avoided = Boolean(gage && gage.excludePolygons.length > 0);
  return (
    <section className="map-card flex w-60 flex-col gap-2 p-2.5 max-desk:gap-0 max-desk:pb-0.5" data-testid="gage-legend" aria-label="Area ganjil-genap">
      <div className="flex items-center gap-2.5">
        <span className="hatch" style={{ '--hatch': avoided ? ACTIVE_COLOR : INACTIVE_COLOR } as React.CSSProperties} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] leading-[18px] font-bold">Area ganjil-genap</h2>
          <p data-testid="gage-legend-state" className="text-[12px] leading-4 text-text-body">
            {avoided ? `Merah: ${gage!.excluded.length + gage!.partial.length} ruas dihindari` : 'Kuning: tidak dihindari'}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <Switch label="Tampilkan" testId="toggle-gage" checked={showGage} onChange={checked => useView.getState().setShowGage(checked)} />
        </div>
        <button type="button" data-testid="zoom-gage" className="link" onClick={onZoomToGage}>Lihat area</button>
      </div>
    </section>
  );
}
