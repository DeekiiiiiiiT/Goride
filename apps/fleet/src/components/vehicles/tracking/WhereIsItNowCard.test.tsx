// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WhereIsItNowCard, type WhereIsItNowCardProps } from './WhereIsItNowCard';
import { VehicleTrackerListChip } from './VehicleTrackerListChip';
import { chipLabel, listChipLabel, type VehicleNow } from './trackingNow';

vi.mock('./VehicleLocationMap', () => ({
  VehicleLocationMap: ({ label, live }: { label: string; live: boolean }) => (
    <div data-testid="map">{`${label}${live ? ' live' : ''}`}</div>
  ),
}));

const NOW = Date.parse('2026-12-07T18:42:00Z'); // Mon 7 Dec, 1:42 PM in Jamaica
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

const car = (over: Partial<VehicleNow>): VehicleNow => ({
  vehicleId: 'v1',
  trackerId: '60918244',
  state: 'online',
  lastFixAt: ago(0),
  lat: 18.04,
  lng: -76.79,
  speedKmh: 42,
  engineOn: true,
  heading: 90,
  ...over,
});

function show(over: Partial<WhereIsItNowCardProps>) {
  const props: WhereIsItNowCardProps = {
    plate: '5404LK',
    title: 'Toyota C-HR 2019',
    driverName: 'Deeki T',
    hasTracker: true,
    now: car({}),
    checkedAt: ago(0),
    loading: false,
    error: null,
    onRefresh: vi.fn(),
    onAddTracker: vi.fn(),
    nowMs: NOW,
    ...over,
  };
  render(<WhereIsItNowCard {...props} />);
  return props;
}

afterEach(cleanup);

describe('WhereIsItNowCard', () => {
  it('Online: chip, live map, speed, engine and last report', () => {
    show({});
    expect(screen.getByText('Online')).toBeTruthy();
    expect(screen.getByTestId('map').textContent).toBe('5404LK live');
    expect(screen.getByText('42 km/h')).toBeTruthy();
    expect(screen.getByText('On')).toBeTruthy();
    expect(screen.getAllByText(/1:42 PM/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Bigger map/ })).toBeTruthy();
  });

  it('Last seen 25 min ago: amber chip and the no-signal note', () => {
    show({ now: car({ state: 'last_seen', lastFixAt: ago(25), speedKmh: 0, engineOn: false }) });
    expect(screen.getByText('Last seen 25 min ago')).toBeTruthy();
    expect(screen.getByTestId('map').textContent).toBe('5404LK');
    expect(screen.getByText(/hasn’t reported for 25 min/)).toBeTruthy();
    expect(screen.getByText('Off')).toBeTruthy();
  });

  it('Offline: day in the chip, dashes for speed and engine', () => {
    show({ now: car({ state: 'offline', lastFixAt: '2026-12-04T23:10:00Z' }) });
    expect(screen.getByText('Offline since Fri 4 Dec')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBe(2);
    expect(screen.getByText(/quiet since Fri 4 Dec, 6:10 PM/)).toBeTruthy();
  });

  it('No tracker: Add a tracker calls back, no map, no refresh', () => {
    const p = show({ hasTracker: false, now: null });
    expect(screen.getByText('No tracker on this vehicle')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a tracker' }));
    expect(p.onAddTracker).toHaveBeenCalled();
    expect(screen.queryByTestId('map')).toBeNull();
    expect(screen.queryByRole('button', { name: /Refresh/ })).toBeNull();
  });

  it('Not reporting yet: no map, Refresh offered', () => {
    show({ now: car({ state: 'not_reporting', lastFixAt: null, lat: null, lng: null }) });
    expect(screen.getByText('Not reporting yet')).toBeTruthy();
    expect(screen.getByText('This tracker hasn’t sent anything yet.')).toBeTruthy();
    expect(screen.queryByTestId('map')).toBeNull();
  });

  it('Can’t load: the server message and Try again', () => {
    const p = show({ now: null, error: 'The tracking server isn’t answering right now.' });
    expect(screen.getByText('Can’t load')).toBeTruthy();
    expect(screen.getByText('The tracking server isn’t answering right now.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(p.onRefresh).toHaveBeenCalled();
  });

  it('first load shows Finding the car…', () => {
    show({ now: null, loading: true, checkedAt: null });
    expect(screen.getByText(/Finding the car/)).toBeTruthy();
  });
});

describe('labels', () => {
  it('list chip words', () => {
    expect(listChipLabel(car({}), NOW)).toBe('Online');
    expect(listChipLabel(car({ state: 'last_seen', lastFixAt: ago(25) }), NOW)).toBe('25 min ago');
    expect(listChipLabel(car({ state: 'offline', lastFixAt: ago(3 * 24 * 60 + 5) }), NOW)).toBe('Offline 3 days');
    expect(listChipLabel(car({ state: 'not_reporting', lastFixAt: null }), NOW)).toBe('Not reporting yet');
    expect(chipLabel(null, NOW)).toBe('No tracker');
  });

  it('list chip: nothing for a car without a tracker; hover text with the time', () => {
    const { container } = render(<VehicleTrackerListChip now={undefined} nowMs={NOW} />);
    expect(container.textContent).toBe('');
    render(<VehicleTrackerListChip now={car({ state: 'last_seen', lastFixAt: ago(25) })} nowMs={NOW} />);
    expect(screen.getByTitle('Tracker last reported at 1:17 PM')).toBeTruthy();
  });
});
