import { describe, expect, it } from 'vitest';
import { buildIsochroneRequest, buildMatrixRequest, isochroneBands, matrixCells, matrixCsv, optimizedOrder } from './analysis';

const A = { lat: -6.1754, lng: 106.8272, label: 'Monas', stopMinutes: 5 };
const B = { lat: -6.2607, lng: 106.8137 };

describe('requests', () => {
  it('crosses every stop with every stop and sends no names or minutes', () => {
    const points = [{ lat: -6.1754, lon: 106.8272 }, { lat: -6.2607, lon: 106.8137 }];
    expect(buildMatrixRequest([A, B], 'auto', {})).toEqual({ sources: points, targets: points, costing: 'auto' });
  });

  it('asks for filled contours, smallest first, with the options of the profile', () => {
    expect(buildIsochroneRequest(A, [15, 5], 'motorcycle', { use_tolls: 0 })).toEqual({
      locations: [{ lat: -6.1754, lon: 106.8272 }],
      costing: 'motorcycle', costing_options: { motorcycle: { use_tolls: 0 } },
      contours: [{ time: 5 }, { time: 15 }], polygons: true,
    });
  });
});

describe('answers', () => {
  const native = { sources_to_targets: [[{ time: 0, distance: 0 }, { time: 600, distance: 11.5 }], [{ time: null, distance: null }, { time: 0, distance: 0 }]] };

  it('reads a matrix, with null for a pair no road connects', () => {
    expect(matrixCells(native)).toEqual([[{ seconds: 0, km: 0 }, { seconds: 600, km: 11.5 }], [null, { seconds: 0, km: 0 }]]);
    expect(matrixCells({})).toEqual([]);
  });

  it('writes the matrix as CSV without the diagonal', () => {
    expect(matrixCsv(matrixCells(native), ['Monas, Jakarta', 'B'])).toBe('dari,ke,menit,km\n"Monas, Jakarta",B,10.0,11.500\nB,"Monas, Jakarta",,\n');
  });

  it('measures the contours, minus their holes', () => {
    const square = (size: number): Array<[number, number]> => [[106, -6], [106 + size, -6], [106 + size, -6 + size], [106, -6 + size], [106, -6]];
    const feature = (contour: number, coordinates: unknown) => ({ properties: { contour }, geometry: { type: 'Polygon', coordinates } });
    const bands = isochroneBands({ features: [feature(15, [square(0.2), square(0.1)]), feature(5, [square(0.1)])] });
    expect(bands.map(band => band.minutes)).toEqual([5, 15]);
    // 0.1 degree is about 11.1 km, so the square is about 123 km².
    expect(bands[0].areaKm2).toBeCloseTo(123, 0);
    expect(bands[1].areaKm2 / bands[0].areaKm2).toBeCloseTo(3, 1);
  });

  it('reads the optimized order only when it names every stop once', () => {
    const trip = (order: number[]) => ({ trip: { locations: order.map(original_index => ({ original_index })) } });
    expect(optimizedOrder(trip([0, 2, 1, 3]), 4)).toEqual([0, 2, 1, 3]);
    expect(optimizedOrder(trip([0, 2, 2, 3]), 4)).toBeNull();
    expect(optimizedOrder(trip([0, 1]), 4)).toBeNull();
  });
});
