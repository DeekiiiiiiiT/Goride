// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { TrackersRead } from './trackersService';

const svc = vi.hoisted(() => ({
  fetchTrackers: vi.fn(),
  fetchTrackerCompanies: vi.fn(),
  fetchFreeVehicles: vi.fn(),
  addTracker: vi.fn(),
  moveTracker: vi.fn(),
  takeOffTracker: vi.fn(),
  connectTracker: vi.fn(),
}));
vi.mock('./trackersService', async (orig) => ({ ...(await orig<object>()), ...svc }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { TrackersPage } from './TrackersPage';

const NOW = Date.now();
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString();
const DATA: TrackersRead = {
  trackingServerUp: true,
  counts: { online: 2, lastSeen: 1, offline: 1, notOnCar: 1 },
  rows: [
    { trackerId: '864636060398211', name: '7731KX box', kind: 'hardware', vehicleId: '7731KX', orgId: 'o2', company: 'Kingston Rides Ltd', plate: '7731KX', car: 'Nissan Note 2017', state: 'offline', lastReportAt: ago(60 * 80) },
    { trackerId: '352093081234567', name: '2210LM box', kind: 'hardware', vehicleId: '2210LM', orgId: 'o2', company: 'Kingston Rides Ltd', plate: '2210LM', car: 'Toyota Axio 2016', state: 'not_connected', lastReportAt: null },
    { trackerId: '864636060455102', name: 'Spare box 1', kind: 'hardware', vehicleId: null, orgId: null, company: null, plate: null, car: null, state: 'online', lastReportAt: ago(1) },
    { trackerId: '864636060412875', name: '5179KZ box', kind: 'hardware', vehicleId: '5179KZ', orgId: 'o1', company: 'Deeki T Fleet', plate: '5179KZ', car: 'Toyota Roomy 2019', state: 'last_seen', lastReportAt: ago(180) },
    { trackerId: '60918244', name: 'Test phone', kind: 'phone', vehicleId: '5404LK', orgId: 'o1', company: 'Deeki T Fleet', plate: '5404LK', car: 'Toyota C-HR 2019', state: 'online', lastReportAt: ago(2) },
  ],
};

beforeEach(() => {
  Object.values(svc).forEach((f) => f.mockReset());
  svc.fetchTrackers.mockResolvedValue(DATA);
  svc.fetchTrackerCompanies.mockResolvedValue([
    { id: 'o1', name: 'Deeki T Fleet' },
    { id: 'o2', name: 'Kingston Rides Ltd' },
  ]);
  svc.fetchFreeVehicles.mockResolvedValue([{ vehicleId: '1505LM', plate: '1505LM', make: 'Honda', model: 'Fit', year: 2018 }]);
});
afterEach(cleanup);

const rowOf = (text: string) => screen.getByText(text).closest('tr') as HTMLElement;

describe('Trackers page', () => {
  it('lists every tracker with the right state and buttons; tiles filter', async () => {
    render(<TrackersPage accessToken="t" />);
    await waitFor(() => expect(screen.getByText('864636060398211')).toBeTruthy());
    expect(within(rowOf('864636060398211')).getByText('Offline')).toBeTruthy();
    expect(within(rowOf('352093081234567')).getByRole('button', { name: 'Connect' })).toBeTruthy();
    expect(within(rowOf('864636060455102')).getByText('Not on a car', { selector: 'span' })).toBeTruthy();
    expect(within(rowOf('864636060455102')).getByRole('button', { name: 'Put on a car' })).toBeTruthy();
    expect(within(rowOf('60918244')).getByText('Phone app')).toBeTruthy();
    expect(within(rowOf('60918244')).getByRole('button', { name: 'Move to another car' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /1\s*Not on a car/ }));
    expect(screen.queryByText('60918244')).toBeNull();
    expect(screen.getByText('864636060455102')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.change(screen.getByPlaceholderText('Search tracker ID, plate or company'), { target: { value: 'kingston' } });
    expect(screen.queryByText('60918244')).toBeNull();
    expect(screen.getByText('352093081234567')).toBeTruthy();
  });

  it('Take off asks first in the app, then takes it off', async () => {
    svc.takeOffTracker.mockResolvedValue({ ok: true });
    render(<TrackersPage accessToken="t" />);
    await waitFor(() => expect(screen.getByText('60918244')).toBeTruthy());
    fireEvent.click(within(rowOf('60918244')).getByRole('button', { name: 'Take off car' }));
    expect(screen.getByText('Take tracker off this car?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it on' }));
    expect(svc.takeOffTracker).not.toHaveBeenCalled();
    fireEvent.click(within(rowOf('60918244')).getByRole('button', { name: 'Take off car' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take off car' }));
    await waitFor(() => expect(svc.takeOffTracker).toHaveBeenCalledWith('t', '60918244'));
  });

  it('Move lists only cars without a tracker and moves it', async () => {
    svc.moveTracker.mockResolvedValue({ ok: true });
    render(<TrackersPage accessToken="t" />);
    await waitFor(() => expect(screen.getByText('864636060412875')).toBeTruthy());
    fireEvent.click(within(rowOf('864636060412875')).getByRole('button', { name: 'Move to another car' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(within(dialog).getByRole('option', { name: '1505LM · Honda Fit 2018' })).toBeTruthy());
    expect(svc.fetchFreeVehicles).toHaveBeenCalledWith('t', 'o1');
    expect(within(dialog).getByText(/5179KZ keeps its past trips/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move tracker' }));
    await waitFor(() => expect(svc.moveTracker).toHaveBeenCalledWith('t', '864636060412875', '1505LM'));
  });

  it('Add shows the server error inside the overlay', async () => {
    svc.addTracker.mockRejectedValue(new Error('This tracker is already on 5179KZ (Deeki T Fleet).'));
    render(<TrackersPage accessToken="t" />);
    await waitFor(() => expect(screen.getByText('60918244')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: '+ Add tracker' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Tracker ID'), { target: { value: '864636060412875' } });
    await waitFor(() => expect(within(dialog).getByRole('option', { name: '1505LM · Honda Fit 2018' })).toBeTruthy());
    expect(within(dialog).getByText('track.roamfleet.co')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add tracker' }));
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toContain('already on 5179KZ'));
  });

  it('tracking server down: banner, Add and Move off; error state offers Try again', async () => {
    svc.fetchTrackers.mockResolvedValueOnce({
      ...DATA,
      trackingServerUp: false,
      rows: [{ ...DATA.rows[4], state: 'cant_reach', lastReportAt: null }],
    });
    render(<TrackersPage accessToken="t" />);
    await waitFor(() => expect(screen.getByText(/Can’t reach the tracking server/)).toBeTruthy());
    expect((screen.getByRole('button', { name: '+ Add tracker' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(rowOf('60918244')).getByRole('button', { name: 'Move to another car' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    svc.fetchTrackers.mockRejectedValueOnce(new Error('The server isn’t answering right now.'));
    render(<TrackersPage accessToken="t" />);
    await waitFor(() => expect(screen.getByText(/Couldn’t load trackers/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByText('60918244')).toBeTruthy());
  });

  it('read-only role: no Add, Move, Take off or Connect buttons', async () => {
    svc.fetchTrackers.mockResolvedValueOnce({ ...DATA, canEdit: false });
    render(<TrackersPage accessToken="t" />);
    await waitFor(() => expect(screen.getByText('60918244')).toBeTruthy());
    expect(screen.getByText('Your role can look at trackers but not change them.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '+ Add tracker' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Take off car' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
  });

  it('tracking login not saved yet: says not set up, not can’t reach', async () => {
    svc.fetchTrackers.mockResolvedValueOnce({ ...DATA, trackingServerUp: false, trackingNotSetUp: true });
    render(<TrackersPage accessToken="t" />);
    await waitFor(() => expect(screen.getByText(/Tracking isn’t set up yet/)).toBeTruthy());
    expect(screen.queryByText(/Can’t reach the tracking server/)).toBeNull();
  });

  it('Add with no name sends the plate as the name', async () => {
    svc.addTracker.mockResolvedValue({ ok: true });
    render(<TrackersPage accessToken="t" />);
    await waitFor(() => expect(screen.getByText('60918244')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: '+ Add tracker' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Tracker ID'), { target: { value: '864636060499999' } });
    await waitFor(() => expect(within(dialog).getByRole('option', { name: '1505LM · Honda Fit 2018' })).toBeTruthy());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add tracker' }));
    await waitFor(() =>
      expect(svc.addTracker).toHaveBeenCalledWith('t', { trackerId: '864636060499999', name: '1505LM', kind: 'hardware', vehicleId: '1505LM' }),
    );
  });
});
