// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ rights: new Set<string>(), service: { notSeen: vi.fn(), notSeenLines: vi.fn(), driverPayout: vi.fn(), driverTransfer: vi.fn() } }));
vi.mock('../../../services/bankCardsService', () => ({ bankCardsService: m.service, BankCardsError: class extends Error {} }));
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ can: (p: string) => m.rights.has(p) }) }));
vi.mock('../../../services/api', () => ({ api: {} }));
import { NotSeenPanel } from './NotSeenPanel';

const base = { driverName: 'Ana Test', weeks: ['2026-11-09'], amount: 50, paidOn: '2026-11-16', reference: null, waiting: false, days: 40 };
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
    expect(m.service.notSeenLines).toHaveBeenCalledWith(-50, '2026-11-16');
    expect(m.service.driverPayout).toHaveBeenCalledWith('L', 'p');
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
