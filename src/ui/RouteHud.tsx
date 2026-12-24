import { naiveLocal, naiveMillis } from '../core/leg-timeline';
import type { AnimationFrame } from '../map/route-layer';
import { legColor } from '../map/route-layer';
import { NO_VALUE, formatSpeed } from './format';
import { useTimeline } from './useTimeline';

/**
 * The route animation's readout: the simulated clock, the leg being driven and how far along the
 * trip the vehicle is. The clock is the first stop's time plus native's trip seconds and the stops
 * made so far, the same arithmetic the waypoint badges use, so it lands on each badge's minute as it
 * passes.
 */
export function RouteHud({ frame }: { frame: AnimationFrame | null }) {
  const timeline = useTimeline();
  if (!frame || frame.done || !timeline) return null;
  const start = timeline.times[0] ? naiveMillis(timeline.times[0].local) : null;
  const clock = start === null ? null : naiveLocal(start + (frame.seconds + (timeline.pauses[frame.leg] ?? 0)) * 1000).slice(11, 16);
  const leg = timeline.legs[frame.leg];
  return (
    <div data-testid="route-hud" className="map-card enter w-60 max-w-full px-3 py-2">
      <div className="flex items-center gap-3">
        <span className="font-display text-[22px] leading-6 font-extrabold tabular-nums">{clock ?? NO_VALUE}</span>
        <span className="flex-1 font-mono text-[11px] leading-4 text-text-body">
          {timeline.labels[frame.leg]} → {timeline.labels[frame.leg + 1]}
          {leg ? <span className="block text-text-muted">{formatSpeed(leg.speedKmh)}</span> : null}
        </span>
        <span className="font-mono text-[12px] font-bold">{Math.round(frame.progress * 100)}%</span>
      </div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-pill border-2 border-border bg-surface-sunken">
        <div className="h-full" style={{ width: `${frame.progress * 100}%`, background: legColor(frame.leg) }} />
      </div>
    </div>
  );
}
