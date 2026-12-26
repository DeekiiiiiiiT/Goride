/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ReconCalculatorBanner } from './ReconCalculatorBanner';

const base = { paused: false, pausedSince: null, pendingUnits: 0, lastComputedAt: null } as never;

describe('ReconCalculatorBanner', () => {
  it('paused is a red button that says Close is off', async () => {
    render(<ReconCalculatorBanner calculator={{ ...(base as object), paused: true, pausedSince: '2026-10-27T00:00:00Z' } as never} />);
    const button = screen.getByTestId('page-alert');
    expect(button.textContent).toMatch(/paused since 27 Oct 2026/);
    await userEvent.click(button);
    expect(screen.getByTestId('page-alert-list').textContent).toMatch(/Close week stays off/);
  });
  it('takes no room on the page while updating or up to date', () => {
    const { container, rerender } = render(<ReconCalculatorBanner calculator={{ ...(base as object), pendingUnits: 3 } as never} />);
    expect(container.innerHTML).toBe('');
    rerender(<ReconCalculatorBanner calculator={base} />);
    expect(container.innerHTML).toBe('');
  });
});
