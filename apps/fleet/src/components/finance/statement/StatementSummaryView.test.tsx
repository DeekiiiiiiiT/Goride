// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ summary: vi.fn(), roster: vi.fn() }));
vi.mock('../../../services/api', () => ({ api: { getStatementSummary: m.summary, getDriversRoster: m.roster } }));
vi.mock('../../../contexts/LedgerPeriodContext', () => ({ useLedgerPeriod: () => ({ period: { startDate: '2026-12-14', endDate: '2026-12-20' } }) }));
import { PhoneFrameProvider, usePhoneShell } from '../../phone/PhoneFrame';
import { StatementSummaryView } from './StatementSummaryView';

/** Where the phone's top bar puts the Filters button. */
const Bar = () => <div ref={usePhoneShell().slotRefs.more} />;

const row = (platform: string) => ({ platform, totalEarnings: 100, cashCollected: 10, tips: 0, tripCount: 2 });
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PhoneFrameProvider>
        <Bar />
        <StatementSummaryView />
      </PhoneFrameProvider>
    </QueryClientProvider>,
  );
const pick = async (name: string) => {
  // On a phone the choices sit behind Filters.
  const filters = screen.queryByRole('button', { name: /^Filters/ });
  if (filters && !screen.queryByRole('dialog')) await userEvent.click(filters);
  await userEvent.click(screen.getByRole('tab', { name }));
};
const farePart = () => screen.getAllByText('Fares').map((t) => t.closest('button')?.getAttribute('aria-expanded')).filter(Boolean);
const cards = () => screen.queryAllByTestId(/^statement-(Uber|Roam|InDrive)$/).map((c) => c.dataset.testid);

describe.each([['desktop', 1440], ['phone', 393]])('Statement summary on a %s', (_size, width) => {
  beforeEach(() => {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('matchMedia', () => ({ matches: width < 768, addEventListener: () => {}, removeEventListener: () => {} }));
    m.roster.mockResolvedValue({ data: [{ id: 'd1', name: 'Ana Test' }] });
    // The whole fleet used two apps this week; this driver only used Uber.
    m.summary.mockImplementation(async ({ driverId }: { driverId?: string }) => ({ summaries: driverId ? [row('Uber')] : [row('Uber'), row('Roam')] }));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('every platform tab opens, there and back', async () => {
    show();
    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(Boolean(screen.queryByRole('button', { name: /^Filters/ }))).toBe(width < 768);
    await waitFor(() => expect(cards()).toEqual(['statement-Uber']));
    for (const [tab, want] of [['All', ['statement-Uber', 'statement-Roam']], ['Roam', ['statement-Roam']], ['InDrive', []], ['All', ['statement-Uber', 'statement-Roam']], ['Uber', ['statement-Uber']]] as const) {
      await pick(tab);
      expect(cards()).toEqual(want);
    }
  });

  it('on All, going from one driver back to the whole fleet keeps the screen open', async () => {
    show();
    await waitFor(() => expect(cards()).toEqual(['statement-Uber']));
    await pick('All');
    expect(cards()).toHaveLength(2);
    for (let round = 0; round < 2; round++) {
      await pick('One driver');
      const box = screen.queryAllByRole('combobox', { name: 'Driver' })[0];
      if (round === 0) await userEvent.selectOptions(box, 'd1');
      await waitFor(() => expect(cards()).toEqual(['statement-Uber']));
      expect(farePart()).toEqual([String(width >= 768)]); // one card alone starts open on a computer
      await pick('Whole fleet');
      await waitFor(() => expect(cards()).toEqual(['statement-Uber', 'statement-Roam']));
      expect(farePart()).toEqual(['false']);
    }
  });
});
