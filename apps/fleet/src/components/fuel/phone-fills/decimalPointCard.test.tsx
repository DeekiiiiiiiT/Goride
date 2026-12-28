/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FinancialTransaction } from '../../../types/data';

const saveFillNumbers = vi.fn();
vi.mock('../../../services/fuelService', () => ({
  fuelService: { saveFillNumbers: (...a: unknown[]) => saveFillNumbers(...a), getStations: async () => [] },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { FuelNeedsLookPanel } from './FuelNeedsLookPanel';

const ID = '0b3c3f8e-5a8a-4d6f-9f43-6b2a1c0de222';
const fill = (moved: boolean) =>
  ({
    id: ID,
    date: '2026-12-28',
    status: 'Pending',
    category: 'Fuel',
    type: 'Expense',
    amount: -1500,
    odometer: 173230,
    paymentMethod: 'Cash',
    driverId: 'drv-1',
    metadata: {
      captureId: ID,
      fuelVolume: 6.7,
      photoReadStatus: 'needs_look',
      priceOutOfLine: true,
      needsLookReason: 'reason',
      readFromPhoto: ['amount', 'liters', 'odometer'],
      ...(moved ? { decimalPointMoved: { amount: 15000, liters: 67 } } : {}),
    },
  }) as unknown as FinancialTransaction;

const show = (moved: boolean) =>
  render(
    <FuelNeedsLookPanel
      transactions={[fill(moved)]}
      driverNames={{}}
      onSaved={vi.fn()}
      onApprove={vi.fn()}
      onApproveWithOdometer={vi.fn()}
      onReject={vi.fn()}
    />,
  );
const box = (id: string) => document.getElementById(`${id}-${ID}`) as HTMLInputElement;

afterEach(() => {
  cleanup();
  saveFillNumbers.mockReset();
});

it('a missed decimal point: the likely numbers are in the boxes and save as they stand', async () => {
  saveFillNumbers.mockResolvedValue(fill(false));
  show(true);
  expect([box('tot').value, box('lit').value]).toEqual(['1500', '6.7']);
  expect(screen.getAllByText('Check the decimal point').length).toBeGreaterThan(0);
  expect(screen.queryByText('Price looks wrong')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Save numbers' }));
  await waitFor(() => expect(saveFillNumbers).toHaveBeenCalledWith(ID, { total: 1500, liters: 6.7 }));
});

it('any other price that looks wrong still starts with empty boxes', () => {
  show(false);
  expect([box('tot').value, box('lit').value]).toEqual(['', '']);
  expect(screen.getAllByText('Price looks wrong').length).toBeGreaterThan(0);
});
