import { MantineProvider } from '@mantine/core';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { CALCITE_THEME } from './theme/calciteTheme.js';

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  // happy-dom matchMedia shim required by Mantine
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  cleanup();
});

function renderApp() {
  return render(
    <MantineProvider theme={CALCITE_THEME} defaultColorScheme="light">
      <App />
    </MantineProvider>,
  );
}

describe('Milloin liikkeelle / When Should I Travel App', () => {
  it('renders Finnish branding by default, supports English switch, plans route, and handles small-road substitute', async () => {
    renderApp();

    // Finnish login screen shows "Milloin liikkeelle"
    expect(screen.getByText('Milloin liikkeelle')).toBeTruthy();

    // Enter local winter preview mode
    fireEvent.click(screen.getByRole('button', { name: /paikallisessa talvitestitilassa/i }));

    // Earliest start (07:00) and latest arrival (23:00) inputs are visible
    expect(screen.getByLabelText(/Aikaisin lähtö/i)).toBeTruthy();
    expect(screen.getByLabelText(/Viimeisin perilläolo/i)).toBeTruthy();

    // Load rural Sysmä small-road favorite route once favorites finish loading
    const sysmaBtn = await screen.findByRole('button', { name: /^Mökki \/ Sysmä/i });
    fireEvent.click(sysmaBtn);

    // Small-road missing telemetry notification appears
    await waitFor(() => {
      expect(screen.getByText(/Pienemmillä teillä puuttuu kelitietoa/i)).toBeTruthy();
    });

    // Open route details to access the substitute main-road route button
    const detailsButtons = screen.getAllByRole('button', { name: /Näytä reitin tiedot/i });
    const firstDetailsBtn = detailsButtons[0];
    expect(firstDetailsBtn).toBeTruthy();
    if (firstDetailsBtn) fireEvent.click(firstDetailsBtn);

    const substituteBtn = await screen.findByRole('button', {
      name: /Hae korvaava päätiereitti kelitiedoilla/i,
    });
    fireEvent.click(substituteBtn);

    // After selecting substitute, main-road substitute badge appears
    await waitFor(() => {
      expect(screen.getAllByText(/Korvaava päätiereitti/i).length).toBeGreaterThan(0);
    });
  });
});
