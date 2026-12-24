/**
 * @vitest-environment jsdom
 * Step 7: Pay / Collect / Write off open over the week and save there (owner, 24 Dec).
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const WEEK = '2026-12-14';
const m = vi.hoisted(() => ({
  collect: [] as unknown[],
  pay: [] as unknown[],
  denied: new Set<string>(),
  api: { collect: vi.fn(), pay: vi.fn(), writeOff: vi.fn(), getMovements: vi.fn(async () => ({ rows: [] })) },
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));
vi.mock('sonner', () => ({ toast: m.toast }));
vi.mock('../../../hooks/useSettlementQueue', async (orig) => ({
  ...(await orig<object>()),
  useSettlementQueue: ({ view }: { view: string }) => ({ data: { rows: view === 'collect' ? m.collect : m.pay }, isLoading: false }),
}));
vi.mock('../../../services/settlementCommandsApi', async (orig) => ({ ...(await orig<object>()), settlementCommandsApi: m.api }));
vi.mock('./useReconApprovals', () => ({ useReconApprovals: () => ({ canApprove: true }) }));
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ can: (p: string) => !m.denied.has(p) }) }));

import { SettlementCommandApiError } from '../../../services/settlementCommandsApi';
import { ReconSettlementStep } from './ReconSettlementStep';

const RUN = { run: { weekKey: WEEK, serviceLine: 'rideshare', version: 1 }, closeCheck: { status: 'ok', blockers: [] } } as never;
const base = { driverId: 'd1', driverName: 'Test Driver', periodAnchor: WEEK, periodEnd: '2026-12-20' };
/** Like the real week: a big pile of trip cash, a small amount owed. */
const owes = { ...base, amountOwed: 2351.89, settlementAmount: -2351.89, cashStillHeld: 29949.29, collectKind: 'driver_owes' };
const held = { ...base, amountOwed: 8500, settlementAmount: -6035, cashStillHeld: 8500, collectKind: 'cash_held' };
const fleet = { ...base, settlementAmount: 400 };

const navigate = vi.fn();
function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ReconSettlementStep run={RUN} onNavigate={navigate} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
beforeEach(() => {
  vi.clearAllMocks();
  m.collect = [];
  m.pay = [];
  m.denied.clear();
});
afterEach(cleanup);

describe('money forms on step 7', () => {
  it('Collect opens the form with what the row says, fixed to this week, and saves without leaving', async () => {
    m.collect = [owes];
    m.api.collect.mockResolvedValue({ success: true });
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Collect' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Driver owes');
    expect(dialog.textContent).toContain('2,351.89');
    expect(dialog.textContent).not.toContain('29,949.29');
    expect(dialog.querySelector('select')).toBeNull();
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('2351.89');
    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(m.api.collect).toHaveBeenCalledTimes(1);
    expect(m.api.collect.mock.calls[0][0]).toMatchObject({ driverId: 'd1', weekAnchor: WEEK, amount: 2351.89, expectedOutstanding: 2351.89 });
    expect(m.toast.success).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('Collect asks how they paid: a bank transfer keeps its method and reference, cash is the start', async () => {
    m.collect = [owes];
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Collect' }));
    expect((screen.getByLabelText('Cash') as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText(/Reference/)).toBeNull();
    await user.click(screen.getByLabelText('Bank transfer'));
    await user.type(screen.getByLabelText(/Reference/), ' TRF 123 ');
    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(m.api.collect).toHaveBeenCalledTimes(1));
    expect(m.api.collect.mock.calls[0][0]).toMatchObject({ method: 'Bank Transfer', reference: 'TRF 123' });
  });

  it('a reference typed before going back to Cash is not saved', async () => {
    m.collect = [owes];
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Collect' }));
    await user.click(screen.getByLabelText('Bank transfer'));
    await user.type(screen.getByLabelText(/Reference/), 'TRF 123');
    await user.click(screen.getByLabelText('Cash'));
    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(m.api.collect).toHaveBeenCalledTimes(1));
    expect(m.api.collect.mock.calls[0][0].method).toBe('Cash');
    expect(m.api.collect.mock.calls[0][0].reference).toBeUndefined();
  });

  it('shows what is left on a part payment, and when it is more than owed', async () => {
    m.collect = [owes];
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Collect' }));
    const amount = screen.getByLabelText('Amount');
    await user.clear(amount);
    await user.type(amount, '2000');
    expect(screen.getByTestId('log-cash-left').textContent).toMatch(/Left after this.*351\.89/);
    await user.clear(amount);
    await user.type(amount, '2400');
    expect(screen.getByTestId('log-cash-left').textContent).toMatch(/More than owed by.*48\.11/);
  });

  it('Cancel saves nothing', async () => {
    m.collect = [owes];
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Collect' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(m.api.collect).not.toHaveBeenCalled();
  });

  it('a changed amount closes the form and says so; no success message', async () => {
    m.collect = [owes];
    m.api.collect.mockRejectedValue(new SettlementCommandApiError('x', 409, 'STALE_RESIDUAL'));
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Collect' }));
    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith(expect.stringMatching(/amount changed/)));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(m.toast.success).not.toHaveBeenCalled();
  });

  it('a dropped connection keeps the form open with what was typed', async () => {
    m.collect = [owes];
    m.api.collect.mockRejectedValue(new TypeError('Failed to fetch'));
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Collect' }));
    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith(expect.stringMatching(/Check your connection/)));
    expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('2351.89');
  });

  it('confirming again after a lost answer reuses the same key; a new amount gets its own', async () => {
    m.collect = [{ ...held, settlementAmount: 6210 }];
    m.api.collect.mockRejectedValue(new TypeError('Failed to fetch'));
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Collect' }));
    const confirm = async (times: number) => {
      await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
      await waitFor(() => expect(m.toast.error).toHaveBeenCalledTimes(times));
    };
    await confirm(1);
    await confirm(2);
    await user.clear(screen.getByLabelText('Amount'));
    await user.type(screen.getByLabelText('Amount'), '50');
    await confirm(3);
    const [one, two, three] = m.api.collect.mock.calls.map((c) => c[0].idempotencyKey);
    expect(two).toBe(one);
    expect(three).not.toBe(one);
  });

  it('the form cannot be closed while it is saving', async () => {
    m.collect = [owes];
    let done: (v: unknown) => void = () => {};
    m.api.collect.mockReturnValue(new Promise((r) => (done = r)));
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Collect' }));
    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    await act(async () => done({ success: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('the form closes when the page says the week changed', async () => {
    m.collect = [owes];
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Collect' }));
    act(() => void window.dispatchEvent(new CustomEvent('recon-week-changed')));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('no Pay while a payout for that driver is still waiting to clear', async () => {
    m.pay = [fleet];
    m.api.getMovements.mockResolvedValueOnce({ rows: [{ kind: 'pay', status: 'pending', driverId: fleet.driverId }] } as never);
    show();
    expect((await screen.findAllByText('Awaiting bank clear')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Pay' })).toBeNull();
  });

  it('paying again after a lost answer reuses the same key', async () => {
    m.pay = [fleet];
    m.api.pay.mockRejectedValue(new TypeError('Failed to fetch'));
    const user = show();
    await user.click(await screen.findByRole('button', { name: 'Pay' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    for (const n of [1, 2]) {
      await user.click(screen.getByRole('button', { name: /^(Confirm|Pay|Yes)/ }));
      await waitFor(() => expect(m.toast.error).toHaveBeenCalledTimes(n));
    }
    const [one, two] = m.api.pay.mock.calls.map((c) => c[0].idempotencyKey);
    expect(one).toBeTruthy();
    expect(two).toBe(one);
  });

  it('Pay opens the two-step payout and saves; a closed week never says "recorded"', async () => {
    m.pay = [fleet];
    m.api.pay.mockRejectedValueOnce(new SettlementCommandApiError('x', 409, 'PERIOD_FROZEN')).mockResolvedValue({ success: true });
    const user = show();
    const pay = async () => {
      await user.click(await screen.findByRole('button', { name: 'Pay' }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(screen.getByRole('button', { name: /^(Confirm|Pay|Yes)/ }));
    };
    await pay();
    await waitFor(() => expect(m.toast.error).toHaveBeenCalledWith(expect.stringMatching(/week is closed/)));
    expect(m.toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await pay();
    await waitFor(() => expect(m.toast.success).toHaveBeenCalled());
    expect(m.api.pay.mock.calls[1][0]).toMatchObject({ driverId: 'd1', weekAnchor: WEEK, amount: 400, expectedOutstanding: 400 });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('cash held: Collect starts at the cash held but tells the server what is owed', async () => {
    m.collect = [held];
    m.api.collect.mockResolvedValue({ success: true });
    const user = show();
    await user.click(screen.getByRole('button', { name: 'Collect' }));
    expect((await screen.findByRole('dialog')).textContent).toContain('Cash held');
    await user.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(m.api.collect).toHaveBeenCalled());
    expect(m.api.collect.mock.calls[0][0]).toMatchObject({ amount: 8500, expectedOutstanding: 6035 });
  });

  it('Write off opens here, never above what is owed', async () => {
    m.collect = [held];
    m.api.writeOff.mockResolvedValue({ success: true });
    const user = show();
    await user.click(screen.getByTestId('recon-write-off'));
    expect((await screen.findByRole('dialog')).textContent).toContain('6,035.00');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('people who may not collect or pay see no buttons', () => {
    m.collect = [owes];
    m.pay = [{ ...fleet, driverId: 'd2', driverName: 'Other' }];
    m.denied.add('settlements.collect').add('settlements.pay');
    show();
    expect(screen.queryByRole('button', { name: 'Collect' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pay' })).toBeNull();
    expect(screen.getByText('Test Driver')).toBeTruthy();
  });
});
