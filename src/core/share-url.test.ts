import { describe, expect, it } from 'vitest';
import { decodeScenario, encodeNames, encodeScenario, type SharedScenario } from './share-url';

const scenario: SharedScenario = {
  waypoints: [{ lat: -6.1754, lng: 106.8272 }, { lat: -6.9175, lng: 107.6191 }],
  profile: 'motorcycle',
  timeMode: 'depart',
  departure: '2026-09-29T07:00',
  plateParity: 'odd',
  options: { use_tolls: 0, top_speed: 80, hazmat: true },
};

describe('share URL', () => {
  it('round-trips a full scenario', () => {
    const encoded = encodeScenario(scenario);
    expect(encoded).toBe('wp=-6.17540,106.82720;-6.91750,107.61910&profile=motorcycle&time=depart&at=2026-09-29T07%3A00&plate=odd&opt=use_tolls:0,top_speed:80,hazmat:true');
    expect(decodeScenario(`?${encoded}`)).toEqual(scenario);
  });

  it('omits defaults so a plain scenario stays short', () => {
    expect(encodeScenario({ ...scenario, profile: 'auto', timeMode: 'now', plateParity: 'off', options: {}, waypoints: [] })).toBe('');
    expect(decodeScenario('')).toEqual({});
  });

  it('drops what it cannot read instead of guessing', () => {
    expect(decodeScenario('wp=-6.1,106.8;abc;95,10;-6.2,106.9&profile=rocket&time=depart&at=tomorrow&plate=maybe&opt=Bad-Key:1,use_ferry:,top_speed:x,use_tolls:1')).toEqual({
      waypoints: [{ lat: -6.1, lng: 106.8 }, { lat: -6.2, lng: 106.9 }],
      options: { use_tolls: 1 },
    });
  });

  it('drops a departure for a day that does not exist', () => {
    expect(decodeScenario('time=depart&at=2026-02-30T07:00')).toEqual({});
    expect(decodeScenario('time=depart&at=2026-02-28T07:00')).toEqual({ timeMode: 'depart', departure: '2026-02-28T07:00' });
  });

  it('carries stop minutes and passed points in the query, and names only in the fragment', () => {
    const waypoints = [{ lat: -6.1, lng: 106.8, label: 'Monas; & "kota"' }, { lat: -6.2, lng: 106.9, stopMinutes: 15 }, { lat: -6.3, lng: 107, via: true }, { lat: -6.4, lng: 107.1 }];
    const query = encodeScenario({ waypoints, profile: 'auto', timeMode: 'now', departure: '', plateParity: 'off', options: {} });
    expect(query).toBe('wp=-6.10000,106.80000;-6.20000,106.90000;-6.30000,107.00000;-6.40000,107.10000&stop=1:15&via=2');
    expect(decodeScenario(`?${query}`, encodeNames(waypoints)).waypoints).toEqual(waypoints);
    expect(encodeNames(waypoints.slice(1))).toBe('');
  });

  it('ignores extras it cannot read', () => {
    expect(decodeScenario('?wp=-6.1,106.8;-6.2,106.9&stop=0:9999,1:x&via=7', '#nama=%E0%A4%A;Blok%20M').waypoints)
      .toEqual([{ lat: -6.1, lng: 106.8 }, { lat: -6.2, lng: 106.9, label: 'Blok M' }]);
  });

  it('caps the stop count at the store limit', () => {
    const wp = Array.from({ length: 30 }, (_, index) => `-6.${index},106.8`).join(';');
    expect(decodeScenario(`wp=${wp}`).waypoints).toHaveLength(25);
  });
});
