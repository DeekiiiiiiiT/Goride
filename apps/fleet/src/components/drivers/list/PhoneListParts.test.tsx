/**
 * @vitest-environment jsdom
 *
 * Drivers list phone parts: actions live behind "⋯", filters in a sheet, Select mode bar.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render as draw, screen } from '@testing-library/react';
import { OnTestPhone } from '../../phone/testOnPhone';
import { PhoneActions, PhoneFilterChips, PhoneFilterSheet, PhoneSelectBar } from './PhoneListParts';

const render = (ui: React.ReactElement) => draw(ui, { wrapper: OnTestPhone });

const OPTS = [
  { value: 'all', label: 'All statuses' },
  { value: 'active', label: 'Active' },
];

describe('PhoneActions', () => {
  it('shows one main button and puts select and export behind "⋯"', () => {
    const onAdd = vi.fn();
    const onSelect = vi.fn();
    const onExport = vi.fn();
    render(
      <PhoneActions onAddDriver={onAdd} canExport onExport={onExport} canSelect onSelect={onSelect} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add driver' }));
    expect(onAdd).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Select drivers' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'More drivers actions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select drivers' }));
    expect(onSelect).toHaveBeenCalled();
  });
});

describe('PhoneFilterSheet', () => {
  it('shows how many filters are on and changes one from the sheet', () => {
    const onStatus = vi.fn();
    render(
      <PhoneFilterSheet
        activeCount={2}
        status="all"
        onStatus={onStatus}
        statusOptions={OPTS}
        tier="all"
        onTier={() => {}}
        tierOptions={[{ value: 'all', label: 'All tiers' }]}
        performance="all"
        onPerformance={() => {}}
        performanceOptions={[{ value: 'all', label: 'All performance' }]}
        followUpsDue={0}
        followUpsOnly={false}
        onFollowUpsOnly={() => {}}
        savedViews={[]}
        onApplyView={() => {}}
        onDeleteView={() => {}}
        onOpenSaveView={() => {}}
        onClearAll={() => {}}
        resultCount={3}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Filters, 2 on' }));
    fireEvent.click(screen.getByRole('button', { name: 'Active' }));
    expect(onStatus).toHaveBeenCalledWith('active');
    expect(screen.getByRole('button', { name: 'Show 3 drivers' })).toBeTruthy();
  });
});

describe('PhoneFilterChips', () => {
  it('takes a filter off with its ×', () => {
    const onRemove = vi.fn();
    render(<PhoneFilterChips chips={[{ key: 'status', label: 'Active', onRemove }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove filter Active' }));
    expect(onRemove).toHaveBeenCalled();
  });
});

describe('PhoneSelectBar', () => {
  it('keeps the actions off until a driver is picked', () => {
    const { rerender } = render(
      <PhoneSelectBar
        count={0}
        canExport
        canEdit
        busy={false}
        onExport={() => {}}
        onSetActive={() => {}}
        onSetInactive={() => {}}
        onDone={() => {}}
      />,
    );
    expect((screen.getByRole('button', { name: 'Set inactive' }) as HTMLButtonElement).disabled).toBe(true);
    rerender(
      <PhoneSelectBar
        count={2}
        canExport
        canEdit
        busy={false}
        onExport={() => {}}
        onSetActive={() => {}}
        onSetInactive={() => {}}
        onDone={() => {}}
      />,
    );
    expect(screen.getByText('2 selected')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Set inactive' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
