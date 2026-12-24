import { useMemo } from 'react';
import { legFigures, waypointTimes, type LegFigures, type WaypointTime } from '../core/leg-timeline';
import { segmentStops } from '../core/request-builder';
import { resultMatchesStops, useScenario } from '../state/scenario';
import { stopLabel } from './format';

export interface Timeline {
  legs: LegFigures[];
  /**
   * One entry per point where a leg starts or ends: leg `i` runs from `times[i]` to `times[i + 1]`.
   * Empty when the run's start time could not be read.
   */
  times: WaypointTime[];
  /** Badge of each of those points (`A`, `2`, `B`): a point that is only passed has no entry. */
  labels: string[];
  /** Position in the stop list of each of those points. */
  stops: number[];
  /** Seconds spent at stops before each leg starts, by leg. */
  pauses: number[];
  /** Seconds spent at every stop together. */
  stopSeconds: number;
}

/**
 * Per-leg figures and per-waypoint clocks for the route on screen, computed from the time control
 * as it was when that route was requested — not as it is now, so editing the departure after a run
 * does not relabel a route that was calculated for another time.
 *
 * Stop minutes are the exception: they are added here and never requested, so an edit shows at once.
 */
export function useTimeline(): Timeline | null {
  const result = useScenario(state => state.result);
  const clock = useScenario(state => state.resultClock);
  const points = useScenario(state => (resultMatchesStops(state) ? state.waypoints : state.resultFor?.waypoints));
  return useMemo(() => {
    if (!result) return null;
    const legs = legFigures(result);
    const listed = points ? segmentStops(points) : [];
    // The response decides: if it split the trip differently, the stops are counted by its legs.
    const stops = listed.length === legs.length + 1 ? listed : Array.from({ length: legs.length + 1 }, (_, index) => index);
    const count = listed === stops && points ? points.length : stops.length;
    const times = clock ? waypointTimes(legs, clock, stops.map(index => points?.[index]?.stopMinutes ?? 0)) : [];
    let pause = 0;
    const pauses = legs.map(leg => {
      const at = times[leg.index];
      if (at) pause += at.leaveOffsetSeconds - at.offsetSeconds;
      return pause;
    });
    return { legs, times, stops, labels: stops.map(index => stopLabel(index, count)), pauses, stopSeconds: pause };
  }, [result, clock, points]);
}
