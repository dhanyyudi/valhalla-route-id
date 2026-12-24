import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('maplibre-gl', () => ({ Marker: class {}, Popup: class {} }));

import { useScenario } from '../state/scenario';
import { VehiclePicker } from './VehiclePicker';

const initial = useScenario.getState();
const scrollIntoView = vi.fn();

beforeEach(() => {
  useScenario.setState(initial, true);
  // jsdom has no layout, so it has no scrollIntoView either.
  Element.prototype.scrollIntoView = scrollIntoView;
  scrollIntoView.mockClear();
});
afterEach(cleanup);

const press = (...keys: string[]) => keys.forEach(key => fireEvent.keyDown(screen.getByRole('combobox'), { key }));

describe('VehiclePicker', () => {
  it('chooses by keyboard, and leaves the choice alone on Escape', () => {
    render(<VehiclePicker />);
    press('ArrowDown', 'ArrowDown', 'Enter');
    expect(useScenario.getState().profile).toBe('motorcycle');
    press('ArrowDown', 'End', 'Escape');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(useScenario.getState().profile).toBe('motorcycle');
  });

  it('ignores a mouse that is still when the list opens under it', () => {
    render(<VehiclePicker />);
    press('ArrowDown');
    // What a browser sends for a row that appears under the pointer.
    fireEvent.mouseOver(screen.getByTestId('profile-pedestrian'));
    fireEvent.mouseEnter(screen.getByTestId('profile-pedestrian'));
    press('ArrowDown', 'Enter');
    expect(useScenario.getState().profile).toBe('motorcycle');
  });

  it('follows a mouse that moves, and chooses on click', () => {
    render(<VehiclePicker />);
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.mouseMove(screen.getByTestId('profile-bicycle'));
    expect(screen.getByRole('combobox').getAttribute('aria-activedescendant')).toBe(screen.getByTestId('profile-bicycle').id);
    fireEvent.click(screen.getByTestId('profile-truck'));
    expect(useScenario.getState().profile).toBe('truck');
  });

  it('scrolls the list into view once, when it opens', () => {
    render(<VehiclePicker />);
    press('ArrowDown', 'ArrowDown', 'ArrowDown');
    expect(scrollIntoView).toHaveBeenCalledOnce();
  });
});
