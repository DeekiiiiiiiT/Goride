// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ rights: new Set<string>(), service: { notSeen: vi.fn(), notSeenLines: vi.fn(), neverCame: vi.fn(), driverPayout: vi.fn(), driverTransfer: vi.fn() } }));
vi.mock('../../../services/bankCardsService', () => ({ bankCardsService: m.service, BankCardsError: class extends Error {} }));
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ can: (p: string) => m.rights.has(p) }) }));
vi.mock('../../../services/api', () => ({ api: {} }));
import { NotSeenPanel } from './NotSeenPanel';

const base = { driverId: 'd', stage: 'missing', driverName: 'Ana Test', weeks: ['2026-11-09'], amount: 50, paidOn: '2026-11-16', reference: null, waiting: false, days: 40 };
const line = { id: 'L', accountId: 'A', postedOn: '2026-11-17', displayText: 'Transfer', amount: 50, status: 'to_review' };
const show = (items: object[], canEdit = true) => {
  m.service.notSeen.mockResolvedValue({ data: { count: items.length, fromDrivers: 0, toDrivers: 0, items } });
  m.service.notSeenLines.mockResolvedValue({ items: [line] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NotSeenPanel accounts={[]} canEdit={canEdit} onClose={vi.fn()} onChanged={vi.fn()} onOpenLine={vi.fn()} onOpenWeek={vi.fn()} />
    </QueryClientProvider>,
  );
};
const find = () => screen.findByRole('button', { name: /^Find it/ }).then((b) => userEvent.click(b));

describe('Not seen in the bank', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.rights = new Set(['settlements.collect', 'settlements.pay']);
  });

  it('view only: the list and Open week, no Find it', async () => {
    show([{ ...base, kind: 'collect', id: 'c' }], false);
    expect(await screen.findByRole('button', { name: /^Open week/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Find it/ })).toBeNull();
  });

  it('without the right to pay drivers a payout can be looked for but not linked', async () => {
    m.rights = new Set(['settlements.collect']);
    show([{ ...base, kind: 'payout', id: 'p' }]);
    await find();
    expect(await screen.findByText('Linking a payout needs the right to pay drivers.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Link' })).toBeNull();
  });

  it('a payout is looked for as money out, and links as a payout', async () => {
    show([{ ...base, kind: 'payout', id: 'p', waiting: true }]);
    await find();
    await userEvent.click(await screen.findByRole('button', { name: 'Link and mark cleared' }));
    expect(m.service.notSeenLines).toHaveBeenCalledWith(-50, '2026-11-16', undefined);
    expect(m.service.driverPayout).toHaveBeenCalledWith('L', 'p');
  });

  it('a payment that never came: told only with the right to take it back, with the reason', async () => {
    show([{ ...base, kind: 'collect', id: 'c' }]);
    await screen.findByRole('button', { name: /^Find it/ });
    expect(screen.queryByRole('button', { name: /^Tell driver/ })).toBeNull();
    cleanup();
    m.rights.add('settlements.reverse');
    m.service.neverCame.mockResolvedValue({ success: true });
    show([{ ...base, kind: 'collect', id: 'c' }]);
    await userEvent.click(await screen.findByRole('button', { name: /^Tell driver/ }));
    expect(screen.getByTestId('bc-tell-owes').textContent).toContain('J$50');
    await userEvent.click(screen.getByRole('button', { name: 'Tell driver' }));
    expect(m.service.neverCame).toHaveBeenCalledWith(expect.objectContaining({ id: 'c', kind: 'collect', amount: 50 }), "It's not in the bank");
  });

  it('another amount shows how far off it is and is accepted at the bank amount', async () => {
    show([{ ...base, kind: 'collect', id: 'c' }]);
    m.service.notSeenLines.mockResolvedValue({ items: [], others: [{ ...line, amount: 45 }] });
    await find();
    expect((await screen.findByTestId('bc-gap')).textContent).toBe('J$5 short');
    await userEvent.click(screen.getByRole('button', { name: 'This is that money' }));
    expect(m.service.driverTransfer).toHaveBeenCalledWith('L', { movementIds: ['c'], acceptAmount: true, seenAmount: 50 });
  });

  it('a whole transfer links as one payment', async () => {
    show([{ ...base, kind: 'transfer', id: 't', weeks: [] }]);
    await screen.findByRole('button', { name: /^Find it/ });
    expect(screen.queryByRole('button', { name: /^Open week/ })).toBeNull();
    await find();
    await userEvent.click(await screen.findByRole('button', { name: 'Link' }));
    expect(m.service.driverTransfer).toHaveBeenCalledWith('L', { paymentId: 't' });
  });
});
