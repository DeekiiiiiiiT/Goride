/** @vitest-environment jsdom */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../../utils/locationService', () => ({
  getCurrentPosition: vi.fn(),
  reverseGeocode: vi.fn(),
  getPlaceDetails: vi.fn(async () => null),
  searchAddress: vi.fn(async () => []),
  debounce: (fn: (...a: unknown[]) => unknown) => fn,
  calculateMultiLegRouteDistance: vi.fn(() => null),
}));

const saveTrips = vi.fn(async (trips: unknown[]) => ({ saved: trips.length, duplicatesKept: 0 }));
vi.mock('../../../services/api', () => ({
  api: {
    getPayWeekStatus: vi.fn(async () => ({ status: 'open', weekStart: '2026-12-07', weekEnd: '2026-12-13' })),
    saveTrips: (trips: unknown[]) => saveTrips(trips),
  },
}));
vi.mock('@roam/platform-ops-ui', () => ({
  api: { getTripsFiltered: vi.fn(async () => ({ data: [] })) },
}));

import { LogTripsDialog } from './LogTripsDialog';

const drivers = [{ id: 'd1', name: 'Marcus Bennett' }];
const vehicles = [{ id: 'v1', plate: '5179KZ', label: 'Toyota Roomy 2019', currentDriverId: 'd1' }];

function open(over: Partial<React.ComponentProps<typeof LogTripsDialog>> = {}) {
  const props = {
    drivers,
    vehicles,
    onClose: vi.fn(),
    onSaved: vi.fn(),
    onOneTrip: vi.fn(),
    ...over,
  };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LogTripsDialog {...props} />
    </QueryClientProvider>,
  );
  return props;
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  saveTrips.mockClear();
});

describe('Log trips window', () => {
  it('asks InDrive or Roam first', () => {
    open();
    expect(screen.getByText('Which app were these trips on?')).toBeTruthy();
    fireEvent.click(screen.getByTestId('log-trips-pick-InDrive'));
    expect(screen.getByText('Log InDrive trips')).toBeTruthy();
  });

  it('shows every box at once: dropoff time beside pickup time, places, note', () => {
    open();
    fireEvent.click(screen.getByTestId('log-trips-pick-InDrive'));
    expect(screen.getByLabelText('Trip 1 pickup time')).toBeTruthy();
    expect(screen.getByLabelText('Trip 1 dropoff time')).toBeTruthy();
    expect(screen.getByLabelText('Trip 1 pickup')).toBeTruthy();
    expect(screen.getByLabelText('Trip 1 dropoff')).toBeTruthy();
    expect(screen.getByPlaceholderText('Anything to remember about this trip')).toBeTruthy();
    expect(screen.queryByText(/Details/)).toBeNull();
  });

  it('Roam has no InDrive fee boxes and no Courier', () => {
    open();
    fireEvent.click(screen.getByTestId('log-trips-pick-Roam'));
    expect(screen.getByText('Log Roam trips')).toBeTruthy();
    expect(screen.queryByLabelText('Trip 1 fee percent')).toBeNull();
    expect(screen.queryByLabelText("Trip 1 my income")).toBeNull();
    expect(screen.queryByRole('button', { name: 'Courier' })).toBeNull();
  });

  it('folds a finished trip to one line with Edit when another is added', () => {
    open();
    fireEvent.click(screen.getByTestId('log-trips-pick-InDrive'));
    fireEvent.change(screen.getByLabelText('Trip 1 pickup time'), { target: { value: '07:05' } });
    fireEvent.change(screen.getByLabelText('Trip 1 fare'), { target: { value: '2200' } });
    fireEvent.change(screen.getByLabelText("Trip 1 my income"), { target: { value: '1932' } });
    fireEvent.click(screen.getByTestId('log-trips-add'));
    expect(screen.getByRole('button', { name: 'Edit trip 1' })).toBeTruthy();
    expect(screen.getByLabelText('Trip 2 pickup time')).toBeTruthy();
    expect(screen.getByText('Driver kept J$1,932.00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit trip 1' }));
    expect(screen.getByLabelText('Trip 1 fare')).toBeTruthy();
  });

  it('flags a dropoff before pickup and keeps Save from going through', async () => {
    open();
    fireEvent.click(screen.getByTestId('log-trips-pick-InDrive'));
    fireEvent.change(screen.getByLabelText('Driver'), { target: { value: 'd1' } });
    fireEvent.change(screen.getByLabelText('Trip 1 pickup time'), { target: { value: '08:02' } });
    fireEvent.change(screen.getByLabelText('Trip 1 dropoff time'), { target: { value: '07:58' } });
    fireEvent.change(screen.getByLabelText('Trip 1 fare'), { target: { value: '2410' } });
    fireEvent.change(screen.getByLabelText("Trip 1 my income"), { target: { value: '2116' } });
    await waitFor(() => expect(screen.getByTestId('log-trips-week').textContent).toMatch(/open/));
    fireEvent.click(screen.getByTestId('log-trips-save'));
    expect(screen.getAllByText('Dropoff is before pickup').length).toBeGreaterThan(0);
    expect(saveTrips).not.toHaveBeenCalled();
  });

  it('asks before switching app with typed trips, then clears them', () => {
    open();
    fireEvent.click(screen.getByTestId('log-trips-pick-InDrive'));
    fireEvent.change(screen.getByLabelText('Trip 1 fare'), { target: { value: '2200' } });
    fireEvent.click(screen.getByTestId('log-trips-switch'));
    expect(screen.getByTestId('log-trips-leave')).toBeTruthy();
    fireEvent.click(within(screen.getByTestId('log-trips-leave')).getByRole('button', { name: 'Switch to Roam' }));
    expect(screen.getByText('Log Roam trips')).toBeTruthy();
    expect((screen.getByLabelText('Trip 1 fare') as HTMLInputElement).value).toBe('');
  });

  it('works out a split fee and saves it', async () => {
    const props = open();
    fireEvent.click(screen.getByTestId('log-trips-pick-InDrive'));
    fireEvent.change(screen.getByLabelText('Driver'), { target: { value: 'd1' } });
    fireEvent.change(screen.getByLabelText('Trip 1 pickup time'), { target: { value: '11:30' } });
    fireEvent.change(screen.getByLabelText('Trip 1 fare'), { target: { value: '2500' } });
    fireEvent.change(screen.getByLabelText('Trip 1 fee percent'), { target: { value: '12.19' } });
    fireEvent.change(screen.getByLabelText('Trip 1 my income'), { target: { value: '2399.01' } });
    expect(screen.getByTestId('log-trips-split').textContent).toMatch(/bonus paid J\$203\.76 · InDrive balance paid J\$100\.99/);
    expect(screen.getByText('Part paid by bonus')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('log-trips-week').textContent).toMatch(/open/));
    fireEvent.click(screen.getByTestId('log-trips-save'));
    await waitFor(() => expect(saveTrips).toHaveBeenCalledTimes(1));
    const saved = (saveTrips.mock.calls[0][0] as Array<Record<string, unknown>>)[0];
    expect(saved).toMatchObject({ indriveBonusFee: 203.76, indriveBalanceDeduction: 100.99 });
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledWith(expect.objectContaining({ platform: 'InDrive', saved: 1 })));
  });

  it('starts each new trip with the last fee %', () => {
    open();
    fireEvent.click(screen.getByTestId('log-trips-pick-InDrive'));
    fireEvent.change(screen.getByLabelText('Trip 1 fare'), { target: { value: '2500' } });
    fireEvent.change(screen.getByLabelText('Trip 1 fee percent'), { target: { value: '12.19' } });
    fireEvent.click(screen.getByTestId('log-trips-add'));
    expect((screen.getByLabelText('Trip 2 fee percent') as HTMLInputElement).value).toBe('12.19');
  });
});
