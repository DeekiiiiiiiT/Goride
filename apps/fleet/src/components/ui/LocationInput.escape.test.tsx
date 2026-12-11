/** @vitest-environment jsdom */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../../utils/locationService', () => ({
  getCurrentPosition: vi.fn(),
  reverseGeocode: vi.fn(),
  getPlaceDetails: vi.fn(async () => null),
  searchAddress: vi.fn(async () => [{ display_name: 'Half Way Tree, Kingston', lat: 18.01, lon: -76.79, place_id: 'p1' }]),
  debounce: (fn: (...a: unknown[]) => unknown) => fn,
}));

import { LocationInput } from './LocationInput';

function Box({ onPick }: { onPick: (a: string) => void }) {
  const [v, setV] = React.useState('');
  return (
    <LocationInput
      aria-label="Pickup"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onAddressSelect={(a) => {
        setV(a);
        onPick(a);
      }}
    />
  );
}

describe('LocationInput inside a dialog', () => {
  it('shows suggestions, Enter picks one and is not passed on', async () => {
    const onPick = vi.fn();
    const outer = vi.fn();
    render(
      <div onKeyDown={(e) => !e.defaultPrevented && outer(e.key)}>
        <Box onPick={onPick} />
      </div>,
    );
    const box = screen.getByLabelText('Pickup');
    fireEvent.change(box, { target: { value: 'Half' } });
    expect(await screen.findByText(/Half Way Tree, Kingston/)).toBeTruthy();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(onPick).toHaveBeenCalledWith(expect.stringContaining('Half Way Tree')));
    expect(outer).not.toHaveBeenCalledWith('Enter');
  });

  it('Escape closes the list but does not reach the dialog', async () => {
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    render(<Box onPick={vi.fn()} />);
    const box = screen.getByLabelText('Pickup');
    fireEvent.change(box, { target: { value: 'Half' } });
    await screen.findByText(/Half Way Tree, Kingston/);
    fireEvent.keyDown(box, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText(/Half Way Tree, Kingston/)).toBeNull());
    expect(onWindowKey).not.toHaveBeenCalled();
    window.removeEventListener('keydown', onWindowKey);
  });
});
