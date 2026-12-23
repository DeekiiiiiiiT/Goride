/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FuelFlagsDesk } from './FuelFlagsDesk';
import { PhoneFrameProvider, usePhoneShell } from '../../phone/PhoneFrame';
import type { FuelFlagDeskRow } from '../../../utils/fuelFillFlagClassify';
import type { FuelEntry } from '../../../types/fuel';
import { formatFuelLogDate } from '../logs/fuelLogDisplay';

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

function makeRow(overrides: {
  entryId: string;
  plate?: string;
  dateYmd?: string;
}): FuelFlagDeskRow {
  const dateYmd = overrides.dateYmd || '2026-09-08';
  const entry = {
    id: overrides.entryId,
    vehicleId: overrides.plate || '5179KZ',
    amount: 40,
    liters: 20,
    date: `${dateYmd}T12:00:00.000Z`,
    location: 'Test Station',
    paymentSource: 'Cash',
    metadata: {},
  } as FuelEntry;
  return {
    entryId: overrides.entryId,
    dateYmd,
    categories: ['Integrity'],
    reasons: [
      {
        code: 'integrity_warning',
        label: 'Integrity warning',
        category: 'Integrity',
        severity: 'warning',
      },
    ],
    primarySeverity: 'warning',
    isFlagged: true,
    hasOpenCritical: false,
    cleared: false,
    status: 'open',
    plate: overrides.plate || '5179KZ',
    driverName: 'Test Driver',
    entry,
  };
}

describe('FuelFlagsDesk Select mode on a phone', () => {
  const wide = window.innerWidth;
  beforeEach(() => {
    window.innerWidth = 393;
    window.matchMedia = (() => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.innerWidth = wide;
    // @ts-expect-error jsdom has none of its own
    delete window.matchMedia;
  });
  function Slots() {
    const { slotRefs } = usePhoneShell();
    return <><div ref={slotRefs.actions} /><div ref={slotRefs.more} /><div ref={slotRefs.footer} /></>;
  }
  const week = (weekStart: string) => ({ weekStart, weekEnd: weekStart, label: weekStart, locked: false });
  function Desk({ start = '2026-09-07', all }: { start?: string; all: FuelFlagDeskRow[] }) {
    const [rows, setRows] = React.useState(all);
    return (
      <PhoneFrameProvider>
        <Slots />
        <FuelFlagsDesk
          periods={[week('2026-09-07'), week('2026-09-14')]}
          selectedWeekStart={start}
          onSelectWeekStart={() => undefined}
          rows={rows}
          canDisposition
          canAcceptCritical
          onAcceptFlag={async (row) => setRows((prev) => prev.map((r) => (r.entryId === row.entryId ? { ...r, status: 'resolved' as const, reasons: r.reasons.map((x) => ({ ...x, resolved: true })) } : r)))}
          embeddedInShell
        />
      </PhoneFrameProvider>
    );
  }
  const three = () => ['a', 'b', 'c'].map((id, i) => makeRow({ entryId: id, plate: `100${i}ZZ`, dateYmd: `2026-09-0${i + 8}` }));
  const tick = (plate: string) => screen.getByRole('checkbox', { name: new RegExp(`^Select ${plate}`) });

  it('closes the sheet after accepting, and the next tick does not open it again', async () => {
    const user = userEvent.setup();
    render(<Desk all={three()} />);
    await user.click(screen.getByRole('button', { name: 'Select' }));
    await user.click(tick('1000ZZ'));
    await user.click(screen.getByRole('button', { name: /deal with 1 selected/i }));
    await user.click(screen.getByRole('button', { name: /accept selected \(1\)/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Select' })).toBeTruthy());
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Select' }));
    await user.click(tick('1001ZZ'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /deal with 1 selected/i })).toBeTruthy();
  });

  it('leaves Select mode when the week changes, so a fill opens again', async () => {
    const user = userEvent.setup();
    const all = three();
    const { rerender } = render(<Desk all={all} />);
    await user.click(screen.getByRole('button', { name: 'Select' }));
    expect(tick('1000ZZ')).toBeTruthy();
    rerender(<Desk all={all} start="2026-09-14" />);
    await waitFor(() => expect(screen.queryByRole('checkbox')).toBeNull());
    await user.click(screen.getByRole('button', { name: /1000ZZ/ }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('FuelFlagsDesk bulk disposition (R5-3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps failed rows selected after partial bulk accept', async () => {
    const user = userEvent.setup();
    const rowA = makeRow({ entryId: 'entry-a', dateYmd: '2026-09-08' });
    const rowB = makeRow({ entryId: 'entry-b', dateYmd: '2026-09-09' });
    const onAcceptFlag = vi.fn(async (row: FuelFlagDeskRow) => {
      if (row.entryId === 'entry-b') throw new Error('save failed');
    });

    render(
      <FuelFlagsDesk
        periods={[
          {
            weekStart: '2026-09-07',
            weekEnd: '2026-09-13',
            label: 'Sep 7 – Sep 13',
            locked: false,
          },
        ]}
        selectedWeekStart="2026-09-07"
        onSelectWeekStart={() => undefined}
        rows={[rowA, rowB]}
        canDisposition
        canAcceptCritical
        onAcceptFlag={onAcceptFlag}
        embeddedInShell
      />,
    );

    await user.click(screen.getByRole('checkbox', { name: /select all open flags/i }));
    await user.click(screen.getByRole('button', { name: /accept selected \(2\)/i }));

    await waitFor(() => {
      expect(onAcceptFlag).toHaveBeenCalledTimes(2);
    });

    const labelA = `Select 5179KZ ${formatFuelLogDate('2026-09-08')}`;
    const labelB = `Select 5179KZ ${formatFuelLogDate('2026-09-09')}`;
    expect(screen.getByRole('checkbox', { name: labelA })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(screen.getByRole('checkbox', { name: labelB })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByText(/1 selected/i)).toBeTruthy();
  });
});
