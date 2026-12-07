// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fillWhenLabel, pumpSentence, usePumpChecks, type PumpCheck } from './pumpCheck';
import { PumpTrackerView } from './PumpTrackerSection';
import { FillsThisWeekCard } from './FillsThisWeekCard';

const checkPumpFills = vi.fn();
vi.mock('../../../services/api', () => ({
  api: {
    checkPumpFills: (ids: string[]) => checkPumpFills(ids),
    getPumpCheckPath: vi.fn(() => new Promise(() => {})),
  },
}));
vi.mock('./PumpMapOverlay', () => ({
  PumpMapOverlay: ({ open, stationName }: { open: boolean; stationName: string }) =>
    open ? <div data-testid="pump-map">{`map ${stationName}`}</div> : null,
}));

const t = (hhmm: string, day = '2026-12-05') => new Date(`${day}T${hhmm}:00-05:00`).toISOString();
const check = (over: Partial<PumpCheck>): PumpCheck => ({
  entryId: 'f1',
  result: 'at_pump',
  reason: null,
  nearestM: 40,
  nearestAt: t('16:16'),
  atFrom: t('16:12'),
  atTo: t('16:21'),
  windowFrom: t('15:30'),
  windowTo: t('17:00'),
  allDay: false,
  final: true,
  ...over,
});

afterEach(cleanup);

describe('pump words', () => {
  it('each result in plain words', () => {
    expect(pumpSentence(check({}))).toBe('Car was there 4:12–4:21 PM');
    expect(pumpSentence(check({ result: 'not_at_pump', nearestM: 2412, nearestAt: t('16:15') }))).toBe(
      'Car was 2.4 km away at 4:15 PM',
    );
    expect(pumpSentence(check({ result: 'no_data' }))).toBe('The tracker sent nothing between 3:30 and 5:00 PM');
    expect(pumpSentence(check({ result: 'no_data', allDay: true }))).toBe('The tracker sent nothing that day');
    expect(pumpSentence(check({ result: 'cant_check', reason: 'station location unknown' }))).toBe(
      'Station location unknown',
    );
    expect(pumpSentence(check({ result: 'cant_check', reason: 'station location unknown' }), true)).toBe(
      'Can’t check: station location unknown',
    );
    expect(fillWhenLabel('2026-12-05', '16:15:00')).toBe('Sat 5 Dec · 4:15 PM');
    expect(fillWhenLabel('2026-12-01', null)).toBe('Tue 1 Dec');
  });
});

describe('Tracker line', () => {
  it('At the pump: chip, sentence, See on map', () => {
    const onSeeMap = vi.fn();
    render(<PumpTrackerView check={check({})} loading={false} error={null} onRetry={vi.fn()} onSeeMap={onSeeMap} />);
    expect(screen.getByText('At the pump')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /See on map/ }));
    expect(onSeeMap).toHaveBeenCalled();
  });

  it('No tracker data has no map button; error offers Try again', () => {
    render(
      <PumpTrackerView check={check({ result: 'no_data' })} loading={false} error={null} onRetry={vi.fn()} onSeeMap={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: /See on map/ })).toBeNull();
    cleanup();
    const onRetry = vi.fn();
    render(
      <PumpTrackerView check={null} loading={false} error="The tracking server isn’t answering right now." onRetry={onRetry} onSeeMap={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('Fills this week', () => {
  const vehicles = [
    { id: '5404LK', licensePlate: '5404LK', make: 'Toyota', model: 'C-HR', gpsTrackerId: '60918244' },
    { id: '5179KZ', licensePlate: '5179KZ', make: 'Toyota', model: 'Roomy', gpsTrackerId: '111' },
    { id: '1505LM', licensePlate: '1505LM', make: 'Honda', model: 'Fit' },
  ] as never[];
  const fuelEntries = [
    { id: 'a', date: '2026-12-03', time: '07:57:00', vehicleId: '5404LK', amount: 5500, vendor: 'FESCO Beechwood' },
    { id: 'b', date: '2026-12-05', time: '16:15:00', vehicleId: '5179KZ', amount: 6000, vendor: 'RUBIS Old Harbour Road' },
    { id: 'c', date: '2026-12-01', vehicleId: '1505LM', amount: 3800, vendor: 'Total Half Way Tree' },
    { id: 'd', date: '2026-11-20', vehicleId: '5404LK', amount: 100, vendor: 'Old week' },
  ] as never[];

  beforeEach(() => {
    checkPumpFills.mockReset();
    checkPumpFills.mockResolvedValue({
      checks: {
        a: check({ entryId: 'a', atFrom: t('07:52', '2026-12-03'), atTo: t('08:03', '2026-12-03') }),
        b: check({ entryId: 'b', result: 'not_at_pump', nearestM: 2400, nearestAt: t('16:15'), atFrom: null, atTo: null }),
      },
    });
  });

  it('only tracked cars in the week; red first; See on map opens the in-app map', async () => {
    render(<FillsThisWeekCard vehicles={vehicles} fuelEntries={fuelEntries} weekStart="2026-11-30" weekEnd="2026-12-06" />);
    await waitFor(() => expect(screen.getByText('Car not at the pump')).toBeTruthy());
    expect(checkPumpFills).toHaveBeenCalledWith(['a', 'b']);
    expect(screen.queryByText('Total Half Way Tree')).toBeNull();
    expect(screen.queryByText('Old week')).toBeNull();
    const items = screen.getAllByRole('listitem');
    expect(items[0].textContent).toContain('RUBIS Old Harbour Road');
    expect(items[1].textContent).toContain('FESCO Beechwood');
    expect(screen.getByText(/1 car has no tracker/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /See on map/ })[0]);
    expect(screen.getByTestId('pump-map').textContent).toBe('map RUBIS Old Harbour Road');
  });

  it('no tracked fills: the empty line and no call', () => {
    render(<FillsThisWeekCard vehicles={vehicles} fuelEntries={[]} weekStart="2026-11-30" weekEnd="2026-12-06" />);
    expect(screen.getByText('No fills on tracked cars this week.')).toBeTruthy();
    expect(checkPumpFills).not.toHaveBeenCalled();
  });
});

describe('usePumpChecks', () => {
  it('more than 200 fills: asks in calls of 200 and keeps every answer', async () => {
    checkPumpFills.mockReset();
    checkPumpFills.mockImplementation(async (ids: string[]) => ({
      checks: Object.fromEntries(ids.map((id) => [id, { entryId: id, result: 'no_data' }])),
    }));
    const ids = Array.from({ length: 450 }, (_, i) => `f` + String(i).padStart(3, '0'));
    function Probe() {
      const { checks, loading } = usePumpChecks(ids);
      return <div data-testid="n">{loading ? 'loading' : Object.keys(checks).length}</div>;
    }
    render(<Probe />);
    await waitFor(() => expect(screen.getByTestId('n').textContent).toBe('450'));
    expect(checkPumpFills.mock.calls.map((c) => c[0].length)).toEqual([200, 200, 50]);
  });
});
