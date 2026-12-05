/**
 * @vitest-environment jsdom
 *
 * InDrive Wallet Center — bonus top-ups.
 * The Fleet top-up / InDrive bonus toggle must drive both the button wording and the
 * category that gets saved, and a row's "Log bonus" must open the in-app overlay
 * with the bonus option already picked.
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mocks = vi.hoisted(() => {
  const fleetRow = {
    driverId: 'kenny',
    periodLoads: 0,
    periodBonuses: 0,
    periodFees: 0,
    lifetimeLoads: 0,
    lifetimeBonuses: 0,
    lifetimeInDriveFees: 0,
    estimatedBalance: 0,
  };
  return {
    fleetRow,
    saveTransaction: vi.fn(),
    deleteTransaction: vi.fn(),
    getDrivers: vi.fn(),
    getIndriveWalletFleet: vi.fn(),
    getLedgerEntries: vi.fn(),
  };
});

vi.mock('../../services/api', () => ({
  api: {
    getDrivers: mocks.getDrivers,
    getIndriveWalletFleet: mocks.getIndriveWalletFleet,
    getLedgerEntries: mocks.getLedgerEntries,
    saveTransaction: mocks.saveTransaction,
    deleteTransaction: mocks.deleteTransaction,
  },
}));

vi.mock('../../hooks/usePermissions', () => ({
  usePermissions: () => ({
    can: () => true,
    canAny: () => true,
    canAll: () => true,
    canView: () => true,
    role: 'fleet_owner',
    organizationId: 'org',
    jwtRole: 'fleet_owner',
    isAtLeast: () => true,
    permissions: [],
  }),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

// eslint-disable-next-line import/first
import { IndriveWalletCenterPage } from './IndriveWalletCenterPage';

const BONUS_HELP = "Credit InDrive added to the driver's wallet. Not paid by the fleet.";

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <IndriveWalletCenterPage />
    </QueryClientProvider>,
  );
}

describe('InDrive Wallet Center — fleet top-up vs InDrive bonus', () => {
  beforeEach(() => {
    mocks.saveTransaction.mockReset().mockResolvedValue({ success: true });
    mocks.deleteTransaction.mockReset().mockResolvedValue({ success: true });
    mocks.getDrivers.mockReset().mockResolvedValue([{ id: 'kenny', name: 'Kenny' }]);
    mocks.getIndriveWalletFleet.mockReset().mockResolvedValue({
      success: true,
      totals: { periodLoads: 0, periodBonuses: 0, periodFees: 0, shortDriverCount: 0 },
      drivers: [mocks.fleetRow],
    });
    mocks.getLedgerEntries.mockReset().mockResolvedValue({
      data: [],
      hasMore: false,
      nextCursor: null,
    });
  });

  it('quick load defaults to Fleet top-up and the toggle switches the button text', async () => {
    renderPage();
    expect(await screen.findByRole('button', { name: 'Save load' })).toBeTruthy();
    expect(screen.queryByText(BONUS_HELP)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'InDrive bonus' }));

    expect(screen.getByRole('button', { name: 'Save bonus' })).toBeTruthy();
    expect(screen.getByText(BONUS_HELP)).toBeTruthy();
  });

  it('shows the Period bonuses tile and column, and the renamed recent card', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Log top-up' });
    expect(screen.getAllByText('Period bonuses').length).toBe(2);
    expect(screen.getAllByText('Period top ups').length).toBe(2);
    expect(screen.getByText(/Recent top-ups & bonuses/i)).toBeTruthy();
    expect(
      screen.getByText(/lifetime top-ups plus InDrive bonuses minus lifetime InDrive fees/i),
    ).toBeTruthy();
  });

  it('Log bonus opens the overlay with bonus picked and saves the bonus category', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Log top-up' });

    fireEvent.click(screen.getByRole('button', { name: 'Log bonus' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Save bonus' })).toBeTruthy();
    expect(within(dialog).getByText(/Kenny/)).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '1000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save bonus' }));

    await waitFor(() => expect(mocks.saveTransaction).toHaveBeenCalledTimes(1));
    expect(mocks.saveTransaction.mock.calls[0][0]).toMatchObject({
      driverId: 'kenny',
      amount: 1000,
      category: 'InDrive Wallet Bonus',
      platform: 'InDrive',
      type: 'Adjustment',
      paymentMethod: 'InDrive Bonus',
    });
  });

  it('Log top-up saves a fleet load (normal top-ups unchanged)', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Log top-up' });

    fireEvent.click(screen.getByRole('button', { name: 'Log top-up' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Save load' })).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '500' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save load' }));

    await waitFor(() => expect(mocks.saveTransaction).toHaveBeenCalledTimes(1));
    expect(mocks.saveTransaction.mock.calls[0][0]).toMatchObject({
      driverId: 'kenny',
      amount: 500,
      category: 'InDrive Wallet Credit',
      paymentMethod: 'Digital Wallet',
    });
  });

  it('switching the overlay toggle to InDrive bonus saves the bonus category', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Log top-up' });

    fireEvent.click(screen.getByRole('button', { name: 'Log top-up' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'InDrive bonus' }));

    expect(within(dialog).getByRole('button', { name: 'Save bonus' })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '250' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save bonus' }));

    await waitFor(() => expect(mocks.saveTransaction).toHaveBeenCalledTimes(1));
    expect(mocks.saveTransaction.mock.calls[0][0]).toMatchObject({
      amount: 250,
      category: 'InDrive Wallet Bonus',
      paymentMethod: 'InDrive Bonus',
    });
  });
});
