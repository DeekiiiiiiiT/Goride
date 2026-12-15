/**
 * @vitest-environment jsdom
 *
 * "I don't know": the TransJam balance for a past week can't be read any more.
 * No balance is kept; next week's check covers this week too.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const fetchRoll = vi.fn();
const postEvent = vi.fn();
vi.mock('../../../services/reconApi', async (orig) => {
  const real = await orig<typeof import('../../../services/reconApi')>();
  return {
    ...real,
    fetchTagAccountRollForward: (...a: unknown[]) => fetchRoll(...a),
    postRunEvent: (...a: unknown[]) => postEvent(...a),
  };
});

import { ReconTagAccountStep } from './ReconTagAccountStep';

const RUN = { run: { serviceLine: 'rideshare', weekKey: '2026-11-30', version: 3 } } as never;

function roll(over: Record<string, unknown> = {}) {
  return {
    weekKey: '2026-11-30',
    priorWeekKey: '2026-11-16',
    carriedWeekKeys: ['2026-11-23'],
    openingMinor: 137500,
    topUpsMinor: 500000,
    tagUsageMinor: 0,
    statementClosingMinor: null,
    expectedClosingMinor: 637500,
    varianceMinor: null,
    ties: false,
    ...over,
  };
}

function renderStep() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ReconTagAccountStep run={RUN} onRefresh={vi.fn()} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  fetchRoll.mockReset();
  postEvent.mockReset();
});

describe('Tag account — I don\'t know', () => {
  it('saves no balance and says next week covers this week', async () => {
    fetchRoll.mockResolvedValue(roll());
    postEvent.mockResolvedValue({});
    const user = userEvent.setup();
    renderStep();

    const unknown = await screen.findByTestId('tag-balance-unknown');
    fetchRoll.mockResolvedValue(roll({ balanceUnknown: true }));
    await user.click(unknown);

    expect(postEvent).toHaveBeenCalledWith('rideshare', '2026-11-30', {
      kind: 'tag_account_statement_closing',
      expectedVersion: 3,
      payload: { statementClosingMinor: null, balanceUnknown: true },
    });
    const card = await screen.findByTestId('tag-unknown-card');
    expect(card.textContent).toContain('Next week');
    expect(screen.queryByTestId('tag-confirm-card')).toBeNull();
    expect(screen.queryByLabelText('Statement closing balance')).toBeNull();
  });

  it('can still type the balance later', async () => {
    fetchRoll.mockResolvedValue(roll({ balanceUnknown: true }));
    const user = userEvent.setup();
    renderStep();

    await user.click(await screen.findByRole('button', { name: 'Enter the balance' }));
    expect(await screen.findByLabelText('Statement closing balance')).toBeTruthy();
  });

  it('is also offered after choosing to type a balance', async () => {
    fetchRoll.mockResolvedValue(roll());
    postEvent.mockResolvedValue({});
    const user = userEvent.setup();
    renderStep();

    await user.click(await screen.findByRole('button', { name: 'TransJam shows a different balance' }));
    await user.click(await screen.findByTestId('tag-balance-unknown-typed'));
    expect(postEvent).toHaveBeenCalledWith('rideshare', '2026-11-30', expect.objectContaining({
      payload: { statementClosingMinor: null, balanceUnknown: true },
    }));
  });
});
