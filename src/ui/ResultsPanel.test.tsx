import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RouteResult } from 'valhalla-browser';

vi.mock('maplibre-gl', () => ({ Marker: class {}, Popup: class {} }));

import { useScenario } from '../state/scenario';
import { useView } from '../state/view';
import { ResultsPanel } from './ResultsPanel';

const waypoints = [{ lat: -6.1754, lng: 106.8272 }, { lat: -6.2, lng: 106.85 }, { lat: -6.3, lng: 106.9 }];
const maneuver = (instruction: string, length: number, time: number) => ({ instruction, type: 0, length, time });

/** Two legs: 1.5 km in 10 minutes, then 12 km in 20. */
const result = {
  native: {
    trip: {
      summary: { length: 13.5, time: 1800, cost: 2000 },
      locations: [{ date_time: '2026-09-28T07:00' }],
      legs: [
        { shape: '', summary: { length: 1.5, time: 600 }, maneuvers: [maneuver('Drive north on Jalan Satu.', 1.5, 600), maneuver('You have arrived.', 0, 0)] },
        { shape: '', summary: { length: 12, time: 1200 }, maneuvers: [maneuver('Turn right onto Jalan Dua.', 12, 1200), maneuver('You have arrived.', 0, 0)] },
      ],
    },
  },
  dataset: { release: 'indonesia-test' },
  diagnostics: { routeMs: 1234, loader: { bytes: 1048576 } },
} as unknown as RouteResult;

const inputs = { waypoints, profile: 'auto', timeMode: 'depart', departure: '2026-09-28T07:00', plateParity: 'off', options: {} } as const;
const initial = useScenario.getState();

function showResult() {
  useScenario.setState({
    ...inputs, status: 'done', result, resultFor: { ...inputs, waypoints: [...waypoints] },
    resultClock: { timeMode: 'depart', departure: '2026-09-28T07:00', startedAt: new Date('2026-09-28T00:00:00Z') },
  });
}

afterEach(() => {
  cleanup();
  useScenario.setState(initial, true);
  useView.setState({ resultsTab: 'summary' });
});

describe('ResultsPanel', () => {
  it('invites a first route and still shows the engine report', () => {
    render(<ResultsPanel geometryPoints={null} />);
    expect(screen.getByText('Belum ada rute')).toBeDefined();
    expect(screen.getByTestId('status-distance').textContent).toBe('-');
    expect(screen.queryByTestId('panel-error')).toBeNull();
  });

  it('names every leg by its stops and counts the clock forward', () => {
    showResult();
    render(<ResultsPanel geometryPoints={42} />);
    expect(screen.getByTestId('leg-row-0').textContent).toContain('A → 1');
    expect(screen.getByTestId('leg-row-0').textContent).toContain('07:10');
    expect(screen.getByTestId('leg-row-1').textContent).toContain('1 → B');
    expect(screen.getByTestId('leg-row-1').textContent).toContain('07:30');
    expect(screen.getByTestId('status-distance').textContent).toBe('13,5 km');
    expect(screen.getByTestId('status-geometry').textContent).toBe('42 titik');
  });

  it('adds the minutes of a stop to the clocks and says so', () => {
    showResult();
    useScenario.setState({ waypoints: waypoints.map((point, index) => (index === 1 ? { ...point, stopMinutes: 20 } : point)) });
    render(<ResultsPanel geometryPoints={42} />);
    expect(screen.getByTestId('leg-row-0').textContent).toContain('07:10');
    expect(screen.getByTestId('leg-row-1').textContent).toContain('07:50');
    expect(screen.getByTestId('stop-note').textContent).toContain('20 mnt');
  });

  it('shows a matrix with an empty pair, and only the engine figures that apply', () => {
    const answer = { ...result, native: { sources_to_targets: [[{ time: 0, distance: 0 }, { time: 600, distance: 5 }], [{ time: null, distance: null }, { time: 0, distance: 0 }]] } } as unknown as RouteResult;
    const points = [{ ...waypoints[0], label: 'Monas' }, waypoints[1]];
    useScenario.setState({ ...inputs, waypoints: points, mode: 'matrix', status: 'done', matrix: { result: answer, waypoints: points, profile: 'auto', options: {}, contours: [] } });
    render(<ResultsPanel geometryPoints={null} />);
    expect(screen.getByTestId('matrix-row-0').textContent).toContain('A Monas');
    expect(screen.getByTestId('matrix-row-0').textContent).toContain('10 mnt5 km');
    expect(screen.getByTestId('matrix-row-1').textContent).toContain('tidak ada');
    expect(screen.queryByTestId('status-distance')).toBeNull();
    expect(screen.getByTestId('status-release').textContent).toBe('indonesia-test');
    expect(screen.queryByTestId('result-stale')).toBeNull();
  });

  it('shows the exact request and answer in the JSON tab', () => {
    showResult();
    useScenario.setState({ requests: { route: { costing: 'auto' } } });
    render(<ResultsPanel geometryPoints={42} />);
    fireEvent.click(screen.getByRole('tab', { name: 'JSON' }));
    expect(screen.getByTestId('json-request').textContent).toContain('"costing": "auto"');
    expect(screen.getByTestId('json-response').textContent).toContain('"length": 13.5');
  });

  it('keeps the directions mounted behind their tab and shows them when it is chosen', () => {
    showResult();
    render(<ResultsPanel geometryPoints={42} />);
    const list = screen.getByTestId('instructions');
    expect(within(list).getByText('Turn right onto Jalan Dua.')).toBeDefined();
    expect(within(list).getByText('Tiba di B')).toBeDefined();
    expect(list.closest('[role="tabpanel"]')!.hasAttribute('hidden')).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Belokan' }));
    expect(list.closest('[role="tabpanel"]')!.hasAttribute('hidden')).toBe(false);
  });

  it('moves between the tabs with the arrow keys', () => {
    render(<ResultsPanel geometryPoints={null} />);
    const selected = () => screen.getByRole('tab', { selected: true });
    fireEvent.keyDown(selected(), { key: 'ArrowRight' });
    expect(selected().textContent).toBe('Belokan');
    expect(document.activeElement).toBe(selected());
    fireEvent.keyDown(selected(), { key: 'Home' });
    fireEvent.keyDown(selected(), { key: 'ArrowLeft' });
    expect(selected().textContent).toBe('Log WASM');
  });

  it('says so when the route no longer answers the controls', () => {
    showResult();
    useScenario.setState({ profile: 'motorcycle' });
    render(<ResultsPanel geometryPoints={42} />);
    expect(screen.getByTestId('result-stale')).toBeDefined();
  });

  it('shows the engine code and message of a failure', () => {
    useScenario.setState({ status: 'error', error: { code: 'NO_ROUTE', message: 'No path could be found for input', nativeCode: 442 } });
    render(<ResultsPanel geometryPoints={null} />);
    const card = screen.getByTestId('panel-error');
    expect(card.textContent).toContain('NO_ROUTE · native 442');
    expect(card.textContent).toContain('No path could be found for input');
  });
});
