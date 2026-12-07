// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { cleanTrackerInput, trackerInputError, VehicleGpsTrackerRow } from './VehicleGpsTrackerRow';

describe('GPS tracker row', () => {
  it('cleans spaces and dashes, upper case', () => {
    expect(cleanTrackerInput(' 3520-9311 2345678 ')).toBe('352093112345678');
    expect(cleanTrackerInput('abc123')).toBe('ABC123');
  });

  it('refuses too short or odd characters', () => {
    expect(trackerInputError('12345')).not.toBeNull();
    expect(trackerInputError('12345#78')).not.toBeNull();
    expect(trackerInputError('60918244')).toBeNull();
    expect(trackerInputError('')).toBeNull();
  });

  it('adds a tracker and shows the server message when refused', async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error('This tracker is already on another vehicle.'));
    render(<VehicleGpsTrackerRow trackerId={null} onSave={onSave} />);
    expect(screen.getByText('No tracker on this vehicle')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add tracker' }));
    fireEvent.change(screen.getByLabelText('Tracker ID (IMEI)'), { target: { value: '6091 8244' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save tracker' }));
    await waitFor(() => expect(screen.getByText('This tracker is already on another vehicle.')).toBeTruthy());
    expect(onSave).toHaveBeenCalledWith('60918244');
  });
});
