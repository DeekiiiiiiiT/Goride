/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReconRunSource } from '../../../services/reconApi';
import { ReconSourcesPartsDesk } from './ReconSourcesParts';
import { buildSourceParts, firstOpenSourcePart, weekStripSummary } from './sourceParts';

const WEEK = '2026-11-23';
const all7 = (v: string) =>
  Object.fromEntries(['23', '24', '25', '26', '27', '28', '29'].map((d) => [`2026-11-${d}`, v]));

const src = (over: Partial<ReconRunSource> & { id: string }): ReconRunSource => ({
  label: over.id,
  requirement: 'required',
  status: 'missing',
  coverage: {},
  ...over,
});

const week: ReconRunSource[] = [
  src({ id: 'uber_bundle', label: 'Uber weekly reports', status: 'received', coverage: all7('covered') }),
  src({ id: 'uber_activity_timeline', label: 'Uber activity timeline', requirement: 'optional', status: 'received' }),
  src({ id: 'indrive_trips', label: 'InDrive trip export' }),
  src({ id: 'roam_trips', label: 'Roam app trips', requirement: 'optional', kind: 'native', status: 'received', coverage: { '2026-11-25': 'covered' } }),
  src({ id: 'toll_usage', label: 'Tag account usage statement' }),
  src({ id: 'toll_topup', label: 'Tag account top-ups' }),
  src({ id: 'cash_tolls', label: 'Cash tolls', requirement: 'optional' }),
  src({ id: 'fuel_card_roam', label: 'Roam-issued fuel card statement', kind: 'external_dependency', status: 'waiting_external' }),
];

function renderDesk(sources: ReconRunSource[], extra: Partial<React.ComponentProps<typeof ReconSourcesPartsDesk>> = {}) {
  const parts = buildSourceParts(sources);
  return render(
    <ReconSourcesPartsDesk
      parts={parts}
      weekKey={WEEK}
      problemsBySource={{}}
      onRemindRoam={() => {}}
      remindBusyId={null}
      weekGrid={() => <div data-testid="grid" />}
      renderSource={(s, { bigUpload }) => (
        <div data-testid={`tile-${s.id}`} data-big={String(bigUpload)}>
          {s.label}
        </div>
      )}
      {...extra}
    />,
  );
}

describe('buildSourceParts', () => {
  it('groups the files into Uber, InDrive, Tolls, Fuel and Check with the right status', () => {
    const parts = buildSourceParts(week);
    expect(parts.map((p) => p.id)).toEqual(['uber', 'indrive', 'tolls', 'fuel', 'check']);
    expect(parts.map((p) => p.status.label)).toEqual(['Done', '1 missing', '2 missing', 'Waiting on Roam', 'Not ready']);
    // Required first, optional after; Roam app trips is only on the last card.
    expect(parts[2].sources.map((s) => s.id)).toEqual(['toll_usage', 'toll_topup', 'cash_tolls']);
    expect(parts.flatMap((p) => (p.id === 'check' ? [] : p.sources)).some((s) => s.id === 'roam_trips')).toBe(false);
  });

  it('leaves out parts with no file for this line and opens on the first missing part', () => {
    const parts = buildSourceParts(week.filter((s) => s.id !== 'indrive_trips'));
    expect(parts.map((p) => p.id)).toEqual(['uber', 'tolls', 'fuel', 'check']);
    expect(firstOpenSourcePart(parts)).toBe(1);
  });

  it('toll rows to fix turn a part amber but never red; all in = Ready', () => {
    const done = week.map((s) => (s.requirement === 'required' ? { ...s, status: 'received' } : s));
    const parts = buildSourceParts(done, { toll_usage: 2 });
    expect(parts.find((p) => p.id === 'tolls')!.status).toEqual({ tone: 'waiting', label: '2 to fix' });
    expect(parts.at(-1)!.status.label).toBe('Ready');
    expect(firstOpenSourcePart(parts)).toBe(parts.length - 1);
  });

  it('an upload still being worked out reads "Reading file…", not missing', () => {
    const reading = week.map((s) =>
      s.id === 'indrive_trips' ? { ...s, lastUpload: { uploadedAt: 'x', fileName: 'a.csv', rowCount: 3, coverageStart: WEEK, coverageEnd: WEEK } } : s,
    );
    expect(buildSourceParts(reading, {}, 1).find((p) => p.id === 'indrive')!.status.label).toBe('Reading file…');
  });
});

describe('weekStripSummary', () => {
  it('says the days in words', () => {
    const d = (state: 'in' | 'none' | 'empty', label = 'Mon') => ({ label, state });
    expect(weekStripSummary(Array(7).fill(d('in')))).toBe('All 7 days in');
    expect(weekStripSummary([d('empty', 'Mon'), ...Array(6).fill(d('in'))])).toBe('6 of 7 days in · Mon has nothing');
    expect(weekStripSummary([d('in'), d('none'), d('none'), d('in'), d('none'), d('none'), d('none')])).toBe(
      '2 days in · 5 marked no activity',
    );
    expect(weekStripSummary(Array(7).fill(d('empty')))).toBe('0 of 7 days in');
  });
});

describe('ReconSourcesPartsDesk', () => {
  it('shows one part at a time and Next / Back / pills move between them', async () => {
    const user = userEvent.setup();
    renderDesk(week);
    // Opens on InDrive (first part with a missing file); its only required file gets the big upload box.
    expect(screen.getByTestId('recon-sources-part-indrive')).toBeTruthy();
    expect(screen.getByTestId('tile-indrive_trips').dataset.big).toBe('true');
    // Other parts stay mounted but hidden, so an open upload keeps its chosen files.
    expect(screen.getByTestId('tile-uber_bundle').closest('[hidden]')).not.toBeNull();
    expect(screen.getByTestId('tile-indrive_trips').closest('[hidden]')).toBeNull();
    expect(screen.getByText('Part 2 of 5')).toBeTruthy();

    await user.click(screen.getByTestId('recon-sources-next'));
    expect(screen.getByTestId('recon-sources-part-tolls')).toBeTruthy();
    expect(screen.getByTestId('tile-toll_usage').dataset.big).toBe('false');
    expect(within(screen.getByTestId('recon-sources-body-tolls')).getByText('Optional')).toBeTruthy();

    await user.click(screen.getByTestId('recon-sources-back'));
    await user.click(screen.getByTestId('recon-sources-back'));
    expect(screen.getByTestId('recon-sources-part-uber')).toBeTruthy();
    expect((screen.getByTestId('recon-sources-back') as HTMLButtonElement).disabled).toBe(true);

    await user.click(screen.getByTestId('recon-sources-pill-check'));
    expect(screen.getByTestId('recon-sources-check')).toBeTruthy();
    expect(screen.queryByTestId('recon-sources-next')).toBeNull();
  });

  it('Check lists what is missing with jump buttons, Remind Roam, and a waiting Continue', async () => {
    const user = userEvent.setup();
    const onRemindRoam = vi.fn();
    const onContinue = vi.fn();
    renderDesk(week, {
      onRemindRoam,
      continueAction: { label: 'Continue to Assign service lines', enabled: false, busy: false, onContinue },
    });
    await user.click(screen.getByTestId('recon-sources-pill-check'));
    const missing = screen.getByTestId('recon-sources-still-missing');
    expect(within(missing).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('4 required')).toBeTruthy();
    expect(screen.getByText(/Roam app trips · filled in by Roam/)).toBeTruthy();
    expect((screen.getByTestId('recon-sources-continue') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('4 required files still to come')).toBeTruthy();

    await user.click(within(missing).getByRole('button', { name: /Remind Roam/ }));
    expect(onRemindRoam).toHaveBeenCalledWith('fuel_card_roam');

    await user.click(within(missing).getByRole('button', { name: 'Go to InDrive' }));
    expect(screen.getByTestId('recon-sources-part-indrive')).toBeTruthy();
  });

  it('when every required file is in, Check opens first and Continue works', async () => {
    const user = userEvent.setup();
    const onContinue = vi.fn();
    const done = week.map((s) => (s.requirement === 'required' ? { ...s, status: 'received' } : s));
    renderDesk(done, {
      continueAction: { label: 'Continue to Assign service lines', enabled: true, busy: false, onContinue },
    });
    expect(screen.getByTestId('recon-sources-check')).toBeTruthy();
    expect(screen.getByText(/is in\.$/)).toBeTruthy();
    await user.click(screen.getByTestId('recon-sources-continue'));
    expect(onContinue).toHaveBeenCalled();
  });
});

describe('ReconSourcesPartsDesk — review fixes', () => {
  it('toll rows to fix in the Uber file point to Uber, not Tolls', async () => {
    const user = userEvent.setup();
    renderDesk(week, { problemsBySource: { uber_bundle: 2 } });
    await user.click(screen.getByTestId('recon-sources-pill-check'));
    expect(screen.queryByTestId('recon-sources-fix-tolls')).toBeNull();
    const fix = screen.getByTestId('recon-sources-fix-uber');
    expect(fix.textContent).toMatch(/2 toll rows in the Uber files still need a fix/);
    await user.click(within(fix).getByRole('button', { name: 'Go to Uber' }));
    expect(screen.getByTestId('recon-sources-part-uber')).toBeTruthy();
    // The note shows on the Uber card only.
    expect(within(screen.getByTestId('recon-sources-body-uber')).getByText(/Fixing these rows now/)).toBeTruthy();
    expect(within(screen.getByTestId('recon-sources-body-tolls')).queryByText(/Fixing these rows now/)).toBeNull();
  });

  it('all files in but Continue still waiting says why', () => {
    const done = week.map((s) => (s.requirement === 'required' ? { ...s, status: 'received' } : s));
    renderDesk(done, {
      continueAction: { label: 'Continue to Tolls', enabled: false, busy: false, onContinue: () => {} },
    });
    expect(screen.getByText(/still working out this week’s numbers/)).toBeTruthy();
    expect(screen.queryByText('Ready', { selector: 'p' })).toBeNull();
  });
});
