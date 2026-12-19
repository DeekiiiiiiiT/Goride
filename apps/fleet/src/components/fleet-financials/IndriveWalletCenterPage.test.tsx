/**
 * @vitest-environment jsdom
 *
 * InDrive Wallet (Stitch redesign). The Top-up / Bonus switch drives the wording and the saved
 * category; each driver card opens the right dialog; the side panel explains the numbers.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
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
    getIndriveWalletChecks: vi.fn(),
    addIndriveWalletCheck: vi.fn(),
    deleteIndriveWalletCheck: vi.fn(),
  };
});

vi.mock('../../services/api', () => ({
  api: {
    getDrivers: mocks.getDrivers,
    getIndriveWalletFleet: mocks.getIndriveWalletFleet,
    getLedgerEntries: mocks.getLedgerEntries,
    saveTransaction: mocks.saveTransaction,
    deleteTransaction: mocks.deleteTransaction,
    getIndriveWalletChecks: mocks.getIndriveWalletChecks,
    addIndriveWalletCheck: mocks.addIndriveWalletCheck,
    deleteIndriveWalletCheck: mocks.deleteIndriveWalletCheck,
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
import { IndriveWalletCenterPage, isWholeMonth, periodOptions, shiftRange } from './IndriveWalletCenterPage';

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

describe('InDrive Wallet — redesign', () => {
  beforeEach(() => {
    mocks.saveTransaction.mockReset().mockResolvedValue({ success: true });
    mocks.deleteTransaction.mockReset().mockResolvedValue({ success: true });
    mocks.getDrivers.mockReset().mockResolvedValue([{ id: 'kenny', name: 'Kenny' }]);
    mocks.getIndriveWalletFleet.mockReset().mockResolvedValue({
      success: true,
      totals: { periodLoads: 0, periodBonuses: 0, periodFees: 0, shortDriverCount: 0 },
      drivers: [mocks.fleetRow],
    });
    mocks.getIndriveWalletChecks.mockReset().mockResolvedValue([]);
    mocks.addIndriveWalletCheck.mockReset().mockResolvedValue({ success: true, id: 'c1' });
    mocks.deleteIndriveWalletCheck.mockReset().mockResolvedValue(undefined);
    mocks.getLedgerEntries.mockReset().mockResolvedValue({
      data: [],
      hasMore: false,
      nextCursor: null,
    });
  });

  it('quick top-up opens from the top button, defaults to Top-up and the switch changes the button', async () => {
    renderPage();
    expect(screen.queryByTestId('indrive-wallet-quick')).toBeNull();
    fireEvent.click(await screen.findByTestId('indrive-wallet-quick-open'));
    const quick = await screen.findByTestId('indrive-wallet-quick');
    expect(quick.getAttribute('role') === 'dialog' || quick.querySelector('[role="dialog"]') || quick.closest('[role="dialog"]')).toBeTruthy();
    expect(await within(quick).findByRole('button', { name: 'Save top-up' })).toBeTruthy();

    fireEvent.click(within(quick).getByRole('button', { name: 'Bonus' }));

    expect(within(quick).getByRole('button', { name: 'Save bonus' })).toBeTruthy();
  });

  it('shows the four cards and the driver card with View transactions', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Open Kenny' });
    expect(screen.getByText('Top-ups')).toBeTruthy();
    expect(screen.getByText('Bonuses')).toBeTruthy();
    expect(screen.getByText('InDrive fees')).toBeTruthy();
    expect(screen.getByText('Drivers short')).toBeTruthy();
    expect(screen.queryByText("This week's top-ups and bonuses")).toBeNull();
    expect(screen.getByRole('button', { name: 'View transactions for Kenny' })).toBeTruthy();
    expect(screen.getByText(/Check balance to match what each driver's InDrive app shows/i)).toBeTruthy();
    expect(screen.getByText('Never checked')).toBeTruthy();
    expect(screen.queryByTestId('indrive-wallet-hero')).toBeNull();
  });

  it('shows the main balance, the bonus balance, the total and who is short', async () => {
    mocks.getIndriveWalletFleet.mockResolvedValue({
      success: true,
      totals: { periodLoads: 0, periodBonuses: 0, periodFees: 293.78, periodFeesFromBonus: 293.78, shortDriverCount: 1 },
      drivers: [{
        ...mocks.fleetRow,
        periodFees: 293.78,
        periodFeesFromBonus: 293.78,
        balance: -2616.46,
        bonusBalance: 755.22,
        estimatedBalance: -1861.24,
        lastCheck: { id: 'c0', day: '2026-12-01', balance: 0, bonusBalance: 0 },
      }],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Open Kenny' });
    const card = screen.getByTestId('indrive-wallet-driver-card');
    expect(within(card).getByText('−J$2,616.46')).toBeTruthy();
    expect(within(card).getByText('J$755.22')).toBeTruthy();
    expect(within(card).getByTestId('indrive-wallet-total').textContent).toBe('−J$1,861.24');
    expect(within(card).getByText('Checked Tue 1 Dec')).toBeTruthy();
    expect(within(card).getByText('Short')).toBeTruthy();
    expect(screen.getByText('J$293.78 paid by bonus')).toBeTruthy();
    expect(screen.queryByTestId('indrive-wallet-hero')).toBeNull();
  });

  it('leaves Roam Rush couriers out (InDrive is rideshare only)', async () => {
    mocks.getDrivers.mockResolvedValue([
      { id: 'kenny', name: 'Kenny', serviceLines: ['rideshare'] },
      { id: 'courier1', name: 'Rush Courier', serviceLines: ['rush_delivery'] },
    ]);
    // The server's wallet list still names the courier; the page must leave it out.
    mocks.getIndriveWalletFleet.mockResolvedValue({
      success: true,
      totals: { periodLoads: 0, periodBonuses: 0, periodFees: 0, periodFeesFromBonus: 0, shortDriverCount: 0 },
      drivers: [mocks.fleetRow, { ...mocks.fleetRow, driverId: 'courier1' }],
    });
    renderPage();
    await screen.findByRole('button', { name: 'Open Kenny' });
    expect(screen.queryByText('Rush Courier')).toBeNull();
    expect(screen.queryByText('courier1')).toBeNull();
    expect(screen.getAllByTestId('indrive-wallet-driver-card')).toHaveLength(1);
  });

  it('opening a driver shows how Roam got to each pot', async () => {
    mocks.getIndriveWalletFleet.mockResolvedValue({
      success: true,
      totals: { periodLoads: 3000, periodBonuses: 0, periodFees: 1580, periodFeesFromBonus: 0, shortDriverCount: 0 },
      drivers: [{
        ...mocks.fleetRow,
        periodLoads: 3000,
        periodFees: 1580,
        lifetimeLoads: 3000,
        sinceFeesFromBalance: 1580,
        sinceFeesFromBonus: 0,
        balance: 3420,
        bonusBalance: 0,
        estimatedBalance: 3420,
        lastCheck: { id: 'c0', day: '2026-12-08', balance: 2000, bonusBalance: 0 },
      }],
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Open Kenny' }));
    const panel = await screen.findByTestId('indrive-wallet-driver-panel');
    expect(within(panel).getByText('How Roam got here')).toBeTruthy();
    expect(within(panel).getByText('Your check · Tue 8 Dec 2026')).toBeTruthy();
    expect(within(panel).getByText('−J$1,580.00')).toBeTruthy();
    expect(within(panel).getByTestId('indrive-panel-now-main').textContent).toBe('J$3,420.00');
    expect(within(panel).getByTestId('indrive-panel-now-bonus').textContent).toBe('J$0.00');

    fireEvent.click(within(panel).getByRole('button', { name: 'Check balance' }));
    expect(await screen.findByTestId('indrive-balance-check-dialog')).toBeTruthy();
    expect(screen.queryByTestId('indrive-wallet-driver-panel')).toBeNull();
  });

  it('Check balance saves what the InDrive app shows', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Open Kenny' });
    fireEvent.click(screen.getByRole('button', { name: 'Check balance' }));

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('None yet for Kenny.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Balance in InDrive'), { target: { value: '-1,250.50' } });
    fireEvent.change(within(dialog).getByLabelText('Bonus balance'), { target: { value: '300' } });
    expect(within(dialog).getByTestId('indrive-balance-check-diff').textContent).toMatch(
      /InDrive shows J\$1,250\.50 less than Roam on the InDrive balance\. Saving moves Roam to −J\$1,250\.50/,
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save balance check' }));

    await waitFor(() => expect(mocks.addIndriveWalletCheck).toHaveBeenCalledTimes(1));
    expect(mocks.addIndriveWalletCheck.mock.calls[0][0]).toMatchObject({
      driverId: 'kenny',
      balance: -1250.5,
      bonusBalance: 300,
    });
  });

  it('Add bonus opens the dialog with bonus picked and saves the bonus category', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Open Kenny' });

    fireEvent.click(screen.getByRole('button', { name: 'Add bonus' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Add bonus for Kenny')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Save bonus' })).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '1000' } });
    expect(within(dialog).getByText(/after this bonus/).textContent).toMatch(/J\$1,000/);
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

  it('Top up saves a fleet load (normal top-ups unchanged)', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Open Kenny' });

    fireEvent.click(screen.getByRole('button', { name: 'Top up' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Top up Kenny')).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '500' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save top-up' }));

    await waitFor(() => expect(mocks.saveTransaction).toHaveBeenCalledTimes(1));
    expect(mocks.saveTransaction.mock.calls[0][0]).toMatchObject({
      driverId: 'kenny',
      amount: 500,
      category: 'InDrive Wallet Credit',
      paymentMethod: 'Digital Wallet',
    });
  });

  it('switching the dialog to Bonus saves the bonus category', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Open Kenny' });

    fireEvent.click(screen.getByRole('button', { name: 'Top up' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Bonus' }));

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

  it('Delete in View transactions asks first, then deletes the top-up', async () => {
    mocks.getLedgerEntries.mockResolvedValue({
      data: [{
        id: 'e1',
        eventType: 'wallet_credit',
        date: '2026-12-09T12:00:00Z',
        driverId: 'kenny',
        netAmount: 3000,
        grossAmount: 3000,
        description: 'batch 12',
        sourceType: 'transaction',
        sourceId: 'tx1',
      }],
      hasMore: false,
      nextCursor: null,
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'View transactions for Kenny' }));
    const list = await screen.findByTestId('indrive-wallet-transactions');
    fireEvent.click(await within(list).findByRole('button', { name: 'Delete top-up' }));

    const dialog = await screen.findByTestId('indrive-wallet-delete-dialog');
    expect(within(dialog).getByText('Wed 9 Dec 2026 · Kenny · Top-up J$3,000.00 · batch 12')).toBeTruthy();
    expect(within(dialog).getByText(/Kenny's InDrive balance will go down by J\$3,000/)).toBeTruthy();
    expect(mocks.deleteTransaction).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete top-up' }));
    await waitFor(() => expect(mocks.deleteTransaction).toHaveBeenCalledWith('tx1'));
  });

  it('View transactions shows each trip fee split between the InDrive balance and the bonus', async () => {
    mocks.getLedgerEntries.mockImplementation(async (p: { eventTypes?: string[] }) => ({
      data: p.eventTypes?.includes('fare_earning')
        ? [{
            id: 'f1',
            eventType: 'fare_earning',
            date: '2026-12-09T12:00:00Z',
            driverId: 'kenny',
            grossAmount: 2500,
            netAmount: 2399.01,
            paymentMethod: 'Cash',
            metadata: { bonusFee: 203.76, feePaidFrom: 'split' },
          }, {
            id: 'f2',
            eventType: 'fare_earning',
            date: '2026-12-08T12:00:00Z',
            driverId: 'kenny',
            grossAmount: 1000,
            netAmount: 1000,
            paymentMethod: 'Card',
          }]
        : [{
            id: 'e1', eventType: 'wallet_credit', date: '2026-12-10T12:00:00Z', driverId: 'kenny',
            netAmount: 3000, grossAmount: 3000, description: 'batch 12', sourceType: 'transaction', sourceId: 'tx1',
          }],
      hasMore: false,
      nextCursor: null,
    }));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'View transactions for Kenny' }));
    const box = await screen.findByTestId('indrive-wallet-transactions');
    await within(box).findByText('Trip fare J$2,500.00 · fee J$304.75 (12.19%)');
    expect(within(box).getAllByTestId('indrive-wallet-tx-row')).toHaveLength(2);
    expect(within(box).getByTestId('indrive-wallet-tx-main').textContent).toBe('+J$2,899.01');
    expect(within(box).getByTestId('indrive-wallet-tx-bonus').textContent).toBe('−J$203.76');
  });

  it('Check balance starts empty every time it opens', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Open Kenny' });
    fireEvent.click(screen.getByRole('button', { name: 'Check balance' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Balance in InDrive'), { target: { value: '-2400' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Check balance' }));
    dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText('Balance in InDrive') as HTMLInputElement).value).toBe('');
  });

  it('Tab stays inside an open dialog', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Open Kenny' });
    fireEvent.click(screen.getByRole('button', { name: 'Check balance' }));
    const dialog = await screen.findByRole('dialog');
    const close = within(dialog).getByRole('button', { name: /Close/ });
    close.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

describe('InDrive Wallet — phone (Stitch screens 64–71)', () => {
  const realWidth = window.innerWidth;
  const realMatch = window.matchMedia;

  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 });
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    mocks.saveTransaction.mockReset().mockResolvedValue({ success: true });
    mocks.getDrivers.mockReset().mockResolvedValue([{ id: 'kenny', name: 'Kenny' }, { id: 'marsha', name: 'Marsha Lee' }]);
    mocks.getIndriveWalletFleet.mockReset().mockResolvedValue({
      success: true,
      totals: { periodLoads: 14500, periodBonuses: 2500, periodFees: 2842, shortDriverCount: 1 },
      drivers: [
        { ...mocks.fleetRow, balance: -3860, bonusBalance: 0, estimatedBalance: -3860 },
        { ...mocks.fleetRow, driverId: 'marsha', balance: 560, bonusBalance: 300, estimatedBalance: 860 },
      ],
    });
    mocks.getIndriveWalletChecks.mockReset().mockResolvedValue([]);
    mocks.getLedgerEntries.mockReset().mockResolvedValue({ data: [], hasMore: false, nextCursor: null });
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: realWidth });
    window.matchMedia = realMatch;
  });

  it('shows three number cards, driver cards with Top up and ⋯, and Bonuses in the ⋯ sheet', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Open Kenny' });
    expect(screen.getByText('Top-ups')).toBeTruthy();
    expect(screen.getByText('J$14,500.00')).toBeTruthy();
    expect(screen.getByText('InDrive fees')).toBeTruthy();
    expect(screen.getByText('Drivers short')).toBeTruthy();
    expect(screen.queryByText('Bonuses')).toBeNull();
    expect(screen.getAllByTestId('indrive-wallet-driver-card')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Top up' })).toHaveLength(2);
    // Kenny is short, so he is first (lowest total first).
    expect(screen.getAllByTestId('indrive-wallet-total')[0].textContent).toBe('−J$3,860.00');

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const more = await screen.findByTestId('indrive-wallet-more-sheet');
    expect(within(more).getByText(/Bonuses J\$2,500\.00 this week/)).toBeTruthy();
    expect(within(more).getByRole('button', { name: 'Refresh' })).toBeTruthy();
  });

  it('the driver ⋯ sheet opens View transactions, Add bonus, Check balance and the driver panel', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'More actions for Marsha Lee' }));
    let sheet = await screen.findByTestId('indrive-wallet-driver-actions');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Add bonus' }));
    const dialog = await screen.findByTestId('indrive-wallet-credit-dialog');
    expect(within(dialog).getByText('Add bonus for Marsha Lee')).toBeTruthy();
    expect(within(dialog).getByText(/after this bonus/).textContent).toMatch(/J\$300\.00/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('indrive-wallet-credit-dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'More actions for Marsha Lee' }));
    sheet = await screen.findByTestId('indrive-wallet-driver-actions');
    fireEvent.click(within(sheet).getByRole('button', { name: 'View transactions' }));
    expect(await screen.findByTestId('indrive-wallet-transactions')).toBeTruthy();
    expect(screen.queryByTestId('indrive-wallet-driver-actions')).toBeNull();
  });

  it('search narrows the cards and says when nothing matches', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Open Kenny' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search driver' }), { target: { value: 'mar' } });
    expect(screen.getAllByTestId('indrive-wallet-driver-card')).toHaveLength(1);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search driver' }), { target: { value: 'zzz' } });
    expect(screen.queryAllByTestId('indrive-wallet-driver-card')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    expect(screen.getAllByTestId('indrive-wallet-driver-card')).toHaveLength(2);
  });

  it('the period button opens the period sheet with weeks Mon–Sun', async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId('indrive-wallet-week-picker'));
    const sheet = await screen.findByTestId('indrive-wallet-period-menu');
    const weeks = periodOptions('week');
    expect(within(sheet).getByRole('button', { name: new RegExp(weeks[0].label) })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: new RegExp(weeks[1].label) }));
    await waitFor(() => expect(screen.getByTestId('indrive-wallet-week-picker').textContent).toContain(weeks[1].label));
    expect(screen.queryByTestId('indrive-wallet-period-menu')).toBeNull();
  });
});

describe('shiftRange', () => {
  it('moves a week by a week', () => {
    expect(shiftRange('2026-12-07', '2026-12-13', -1)).toEqual({ from: '2026-11-30', to: '2026-12-06' });
  });
  it('moves a whole month by a month', () => {
    expect(shiftRange('2026-11-01', '2026-11-30', -1)).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(shiftRange('2026-01-01', '2026-01-31', 1)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
  it('moves other ranges by their own length', () => {
    expect(shiftRange('2026-12-01', '2026-12-10', 1)).toEqual({ from: '2026-12-11', to: '2026-12-20' });
  });
});

describe('week and month picker', () => {
  it('lists weeks Mon–Sun and whole months, newest first', () => {
    const today = new Date(2026, 11, 11, 12);
    const weeks = periodOptions('week', today);
    expect(weeks[0]).toEqual({ from: '2026-12-07', to: '2026-12-13', label: 'Mon 7 Dec – Sun 13 Dec 2026' });
    expect(weeks[1].from).toBe('2026-11-30');
    const months = periodOptions('month', today);
    expect(months[0]).toEqual({ from: '2026-12-01', to: '2026-12-31', label: 'December 2026' });
    expect(months[1]).toEqual({ from: '2026-11-01', to: '2026-11-30', label: 'November 2026' });
    expect(isWholeMonth('2026-11-01', '2026-11-30')).toBe(true);
    expect(isWholeMonth('2026-11-23', '2026-11-29')).toBe(false);
  });

  it('picking Month then a month shows that month and the arrows move by a month', async () => {
    renderPage();
    fireEvent.click(await screen.findByTestId('indrive-wallet-week-picker'));
    const menu = await screen.findByTestId('indrive-wallet-period-menu');
    fireEvent.click(within(menu).getByRole('button', { name: 'Month' }));
    const months = periodOptions('month');
    fireEvent.click(within(menu).getByRole('button', { name: new RegExp(months[1].label) }));
    await waitFor(() => expect(screen.getByTestId('indrive-wallet-week-picker').textContent).toContain(months[1].label));
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await waitFor(() => expect(screen.getByTestId('indrive-wallet-week-picker').textContent).toContain(months[2].label));
  });
});
