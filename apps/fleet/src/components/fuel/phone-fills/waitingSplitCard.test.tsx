/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FinancialTransaction } from '../../../types/data';

const saveFillNumbers = vi.fn();
vi.mock('../../../services/fuelService', () => ({
  fuelService: { saveFillNumbers: (...a: unknown[]) => saveFillNumbers(...a), getStations: async () => [] },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { FuelNeedsLookPanel } from './FuelNeedsLookPanel';

// A Gas Card + Cash fill saved on a phone with no signal whose pump photo couldn't be read
// (driver offline P0.5): the server's J$0 cash-part row, now Needs a look.
const CAP = '0b3c3f8e-5a8a-4d6f-9f43-6b2a1c0de111';
const waitingSplit = {
  id: CAP,
  date: '2026-12-17',
  time: '09:10:00',
  status: 'Pending',
  category: 'Fuel',
  type: 'Expense',
  amount: 0,
  odometer: 200800,
  paymentMethod: 'RideShare Cash',
  driverId: 'drv-1',
  metadata: {
    captureId: CAP,
    fillGroupId: CAP,
    splitRole: 'cash',
    splitWaitingForRead: true,
    awaitingCashStatement: true,
    photoReadStatus: 'needs_look',
    needsLookReason: "Couldn't read the total and litres",
    locationMetadata: { lat: 18, lng: -77 },
  },
} as unknown as FinancialTransaction;

afterEach(() => {
  cleanup();
  saveFillNumbers.mockReset();
});

function show() {
  const onApprove = vi.fn();
  const onSaved = vi.fn();
  render(
    <FuelNeedsLookPanel
      transactions={[waitingSplit]}
      driverNames={{ 'drv-1': 'Andre Campbell' }}
      onSaved={onSaved}
      onApprove={onApprove}
      onApproveWithOdometer={vi.fn()}
      onReject={vi.fn()}
    />,
  );
  return { onApprove, onSaved };
}

describe('Review Queue card for a waiting Gas Card + Cash fill', () => {
  it('the older kept row for a refused phone split gets the same card (no Approve)', () => {
    const kept = {
      ...waitingSplit,
      id: `refused-fill-${CAP}`,
      metadata: { captureId: CAP, refusedKind: 'split', refusedCode: 'MODULE_DISABLED', photoReadStatus: 'needs_look', needsLookReason: "Gas Card + Cash isn't switched on", locationMetadata: { lat: 18, lng: -77 } },
    } as unknown as FinancialTransaction;
    render(<FuelNeedsLookPanel transactions={[kept]} driverNames={{}} onSaved={vi.fn()} onApprove={vi.fn()} onApproveWithOdometer={vi.fn()} onReject={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Save numbers and make the fill/ })).toBeInTheDocument();
  });

  it('says it is Gas Card + Cash and offers no Approve', () => {
    show();
    expect(screen.getAllByText('Gas Card + Cash').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/make the card part and the cash part/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Save numbers and make the fill/ })).toBeDisabled();
  });

  it('typed total and litres make the fill — never an approve', async () => {
    const done = { ...waitingSplit, metadata: { captureId: CAP, fillGroupId: CAP, splitRole: 'cash', awaitingCashStatement: true } };
    saveFillNumbers.mockResolvedValue(done);
    const { onApprove, onSaved } = show();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Total amount/), '6000');
    await user.type(screen.getByLabelText(/Volume \(litres\)/), '30');
    await user.click(screen.getByRole('button', { name: /Save numbers and make the fill/ }));
    expect(saveFillNumbers).toHaveBeenCalledWith(CAP, { total: 6000, liters: 30 });
    expect(onSaved).toHaveBeenCalledWith(done);
    expect(onApprove).not.toHaveBeenCalled();
  });

  it('a refusal shows the reason and keeps the card', async () => {
    saveFillNumbers.mockRejectedValue(new Error('Duplicate gas card fill detected'));
    const { onSaved } = show();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Total amount/), '6000');
    await user.type(screen.getByLabelText(/Volume \(litres\)/), '30');
    await user.click(screen.getByRole('button', { name: /Save numbers and make the fill/ }));
    const { toast } = await import('sonner');
    expect(toast.error).toHaveBeenCalledWith('Duplicate gas card fill detected');
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Save numbers and make the fill/ })).toBeInTheDocument();
  });
});
