import { describe, expect, it } from 'vitest';
import { buildRouteRequest, segmentStops, type Scenario } from './request-builder';

const base: Scenario = {
  waypoints: [{ lng: 106.8272, lat: -6.1754 }, { lng: 107.6191, lat: -6.9175 }],
  profile: 'motorcycle',
  timeMode: 'depart',
  departure: '2026-09-28T07:00',
  options: {},
};

describe('buildRouteRequest', () => {
  it('maps waypoints, profile and departure time', () => {
    expect(buildRouteRequest(base)).toEqual({
      locations: [{ lat: -6.1754, lon: 106.8272 }, { lat: -6.9175, lon: 107.6191 }],
      costing: 'motorcycle',
      date_time: { type: 1, value: '2026-09-28T07:00' },
      directions_options: { language: 'id-ID', units: 'kilometers' },
    });
  });

  it('switches to arrive_by and omits empty options', () => {
    const request = buildRouteRequest({ ...base, timeMode: 'arrive', options: { use_tolls: 0 } });
    expect(request.date_time).toEqual({ type: 2, value: '2026-09-28T07:00' });
    expect(request.costing_options).toEqual({ motorcycle: { use_tolls: 0 } });
  });

  it('marks a passed point as via, never A or B, and sends no name or minutes', () => {
    const waypoints = [{ lat: 1, lng: 2, via: true }, { lat: 3, lng: 4, via: true, label: 'x' }, { lat: 5, lng: 6, stopMinutes: 5 }, { lat: 7, lng: 8, via: true }];
    expect(buildRouteRequest({ waypoints, profile: 'auto', timeMode: 'now', departure: '', options: {} }).locations)
      .toEqual([{ lat: 1, lon: 2 }, { lat: 3, lon: 4, type: 'via' }, { lat: 5, lon: 6 }, { lat: 7, lon: 8 }]);
    expect(segmentStops(waypoints)).toEqual([0, 2, 3]);
  });

  it('omits date_time in now mode', () => {
    expect(buildRouteRequest({ ...base, timeMode: 'now' }).date_time).toBeUndefined();
  });

  it('carries exclude_polygons, longitude first, when the constraint supplies rings', () => {
    const ring: number[][] = [[106.82, -6.18], [106.83, -6.18], [106.83, -6.19], [106.82, -6.18]];
    const request = buildRouteRequest({ ...base, excludePolygons: [ring, ring] });
    expect(request.exclude_polygons).toEqual([ring, ring]);
    // The SDK type admits both forms; the engine reads coordinates, so the value must stay numeric.
    // A regression that stringified it would silently disable the exclusion.
    expect(Array.isArray((request.exclude_polygons as number[][][])[0][0])).toBe(true);
  });

  it('omits exclude_polygons entirely when the constraint does not apply', () => {
    // This is the "Nonaktif changes nothing" regression: the request for a scenario without the
    // constraint must be exactly the object this builder produced before the feature existed.
    const withoutField = buildRouteRequest(base);
    expect(buildRouteRequest({ ...base, excludePolygons: [] })).toEqual(withoutField);
    expect('exclude_polygons' in withoutField).toBe(false);
    expect(Object.keys(withoutField).sort()).toEqual(['costing', 'date_time', 'directions_options', 'locations']);
  });
});
