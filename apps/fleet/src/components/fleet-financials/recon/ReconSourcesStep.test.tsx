/**
 * @vitest-environment jsdom
 */
import { weekDayKeys } from '@roam/finance-core';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  ReconSourceCard,
  attestNoneButtonLabel,
  uncoveredDaysForSource,
} from './ReconSourcesStep';

describe('uncoveredDaysForSource', () => {
  it('returns only days that are not covered or zero_attested', () => {
    expect(
      uncoveredDaysForSource('2026-10-05', {
        '2026-10-05': 'covered',
        '2026-10-06': 'zero_attested',
        '2026-10-07': 'missing',
      }),
    ).toEqual(['2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11']);
  });
});

describe('attestNoneButtonLabel', () => {
  it('names a few empty days and counts when many', () => {
    expect(attestNoneButtonLabel(['2026-10-07'])).toMatch(/No activity on Wed/i);
    expect(
      attestNoneButtonLabel(['2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10']),
    ).toBe('No activity on 4 empty days');
  });
});

describe('ReconSourceCard', () => {
  it('renders a missing required source with action affordances', () => {
    render(
      <ReconSourceCard
        weekKey="2026-10-05"
        source={{
          id: 'toll_usage',
          label: 'Tag account usage statement',
          requirement: 'required',
          status: 'missing',
          coverage: {},
        }}
        onUpload={() => {}}
        onAttestNone={() => {}}
      />,
    );
    expect(screen.getByTestId('recon-source-toll_usage')).toBeTruthy();
    expect(screen.getByText(/Tag account usage statement/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Upload statement/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /No activity on empty days/i })).toBeTruthy();
  });

  it('attests only uncovered days and labels them on the button', async () => {
    const onAttestNone = vi.fn();
    const user = userEvent.setup();
    render(
      <ReconSourceCard
        weekKey="2026-10-05"
        source={{
          id: 'toll_usage',
          label: 'Tag account usage statement',
          requirement: 'required',
          status: 'partial',
          coverage: {
            '2026-10-05': 'covered',
            '2026-10-06': 'covered',
            '2026-10-07': 'covered',
            '2026-10-08': 'covered',
            '2026-10-09': 'missing',
            '2026-10-10': 'missing',
            '2026-10-11': 'missing',
          },
        }}
        onUpload={() => {}}
        onAttestNone={onAttestNone}
      />,
    );
    const btn = screen.getByRole('button', { name: /No activity on Fri, Sat, Sun/i });
    fireEvent.pointerMove(btn, { pointerType: 'mouse' });
    await user.click(btn);
    expect(onAttestNone).toHaveBeenCalledWith('toll_usage', [
      '2026-10-09',
      '2026-10-10',
      '2026-10-11',
    ]);
  });

  it('shows Upload on uber_bundle and indrive_trips cards', () => {
    const { rerender } = render(
      <ReconSourceCard
        weekKey="2026-10-05"
        source={{
          id: 'uber_bundle',
          label: 'Uber week bundle',
          requirement: 'required',
          status: 'missing',
          coverage: {},
        }}
        onUpload={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: /^Upload$/i })).toBeTruthy();

    rerender(
      <ReconSourceCard
        weekKey="2026-10-05"
        source={{
          id: 'indrive_trips',
          label: 'InDrive trips',
          requirement: 'required',
          status: 'missing',
          coverage: {},
        }}
        onUpload={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: /^Upload$/i })).toBeTruthy();
  });

  it('shows Remind Roam for waiting external fuel without fleet upload', () => {
    render(
      <ReconSourceCard
        weekKey="2026-10-05"
        source={{
          id: 'fuel_card_roam',
          label: 'Roam-issued fuel card statement',
          kind: 'external_dependency',
          requirement: 'required',
          status: 'waiting_external',
          coverage: {},
        }}
        onRemindRoam={() => {}}
        onUpload={() => {}}
        canUploadExternalSources={false}
      />,
    );
    expect(screen.getByRole('button', { name: /Remind Roam/i })).toBeTruthy();
    expect(screen.getByTestId('recon-source-chip').textContent).toBe('Waiting on Roam');
    expect(screen.getAllByText(/Waiting on Roam/i).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Upload/i })).toBeNull();
  });

  it('RF-06: Roam fuel card is read-only on the week page, even for Roam staff', () => {
    render(
      <ReconSourceCard
        weekKey="2026-10-05"
        source={{
          id: 'fuel_card_roam',
          label: 'Roam-issued fuel card statement',
          kind: 'external_dependency',
          requirement: 'required',
          status: 'waiting_external',
          coverage: {},
        }}
        onRemindRoam={() => {}}
        onUpload={() => {}}
        onAttestNone={() => {}}
        canUploadExternalSources
      />,
    );
    expect(screen.getByRole('button', { name: /Remind Roam/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Upload statement/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /No activity on empty days/i })).toBeNull();
  });

  it('RF-06: a received Roam fuel card says "Received from Roam" and has no buttons', () => {
    render(
      <ReconSourceCard
        weekKey="2026-09-21"
        source={{
          id: 'fuel_card_roam',
          label: 'Roam-issued fuel card statement',
          kind: 'external_dependency',
          requirement: 'required',
          status: 'received',
          coverage: {},
        }}
        onRemindRoam={() => {}}
        onUpload={() => {}}
        onAttestNone={() => {}}
        canUploadExternalSources
      />,
    );
    expect(screen.getByText('Received from Roam')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('hides No activity on waiting Roam fuel without recon.external_sources', () => {
    render(
      <ReconSourceCard
        weekKey="2026-10-05"
        source={{
          id: 'fuel_card_roam',
          label: 'Roam-issued fuel card statement',
          kind: 'external_dependency',
          requirement: 'required',
          status: 'waiting_external',
          coverage: {},
        }}
        onRemindRoam={() => {}}
        onUpload={() => {}}
        onAttestNone={() => {}}
        canUploadExternalSources={false}
      />,
    );
    expect(screen.queryByRole('button', { name: /No activity/i })).toBeNull();
  });
});

describe('ReconSourceCard — WRA-70 upload receipt', () => {
  const lastUpload = {
    uploadedAt: '2026-11-17T19:36:44.000Z',
    fileName: 'timeline.csv',
    rowCount: 550,
    coverageStart: '2026-11-09',
    coverageEnd: '2026-11-15',
  };

  it('shows receipt and amber checking while calculator is pending', () => {
    render(
      <ReconSourceCard
        weekKey="2026-11-09"
        pendingUnits={1}
        source={{
          id: 'uber_activity_timeline',
          label: 'Uber activity timeline',
          requirement: 'optional',
          status: 'missing',
          coverage: {},
          lastUpload,
        }}
        onUpload={() => {}}
        onAttestNone={() => {}}
      />,
    );
    expect(screen.getByTestId('recon-source-upload-receipt').textContent).toMatch(/timeline\.csv/);
    expect(screen.getByTestId('recon-source-uber_activity_timeline').textContent).toMatch(
      /Uploaded — checking/,
    );
  });

  it('shows uploaded-but-nothing-for when still missing after publish', () => {
    render(
      <ReconSourceCard
        weekKey="2026-11-09"
        pendingUnits={0}
        source={{
          id: 'uber_activity_timeline',
          label: 'Uber activity timeline',
          requirement: 'optional',
          status: 'missing',
          coverage: { '2026-11-09': 'missing', '2026-11-10': 'missing' },
          lastUpload: { ...lastUpload, rowCount: 0 },
        }}
        onUpload={() => {}}
        onAttestNone={() => {}}
      />,
    );
    expect(screen.getByTestId('recon-source-uber_activity_timeline').textContent).toMatch(
      /Uploaded, but nothing for/,
    );
  });

  it('shows receipt on received source', () => {
    render(
      <ReconSourceCard
        weekKey="2026-11-09"
        source={{
          id: 'uber_activity_timeline',
          label: 'Uber activity timeline',
          requirement: 'optional',
          status: 'received',
          coverage: {},
          lastUpload,
        }}
      />,
    );
    expect(screen.getByTestId('recon-source-upload-receipt')).toBeTruthy();
  });
});

describe('ReconSourceCard — WRA-71 InDrive logged days', () => {
  const lastUpload = {
    uploadedAt: '2026-11-17T18:00:00.000Z',
    fileName: 'indrive.csv',
    rowCount: 12,
    coverageStart: '2026-11-09',
    coverageEnd: '2026-11-15',
  };

  it('shows logged-day line beside upload receipt and attest empty days only', async () => {
    const onAttestNone = vi.fn();
    const user = userEvent.setup();
    render(
      <ReconSourceCard
        weekKey="2026-11-09"
        source={{
          id: 'indrive_trips',
          label: 'InDrive trip export',
          requirement: 'required',
          status: 'partial',
          coverage: {
            '2026-11-09': 'missing',
            '2026-11-10': 'missing',
            '2026-11-11': 'missing',
            '2026-11-12': 'missing',
            '2026-11-13': 'missing',
            '2026-11-14': 'missing',
            '2026-11-15': 'covered',
          },
          lastUpload,
          loggedDays: [{ day: '2026-11-15', tripCount: 8, amountMajor: 10650 }],
        }}
        onUpload={() => {}}
        onAttestNone={onAttestNone}
      />,
    );
    expect(screen.getByTestId('recon-source-upload-receipt').textContent).toMatch(/indrive\.csv/);
    expect(screen.getByTestId('recon-source-indrive-logged-day').textContent).toMatch(
      /Sun 15 · 8 trips logged · J\$10,650/,
    );
    const btn = screen.getByRole('button', { name: /No activity on 6 empty days/i });
    await user.click(btn);
    expect(onAttestNone).toHaveBeenCalledWith('indrive_trips', [
      '2026-11-09',
      '2026-11-10',
      '2026-11-11',
      '2026-11-12',
      '2026-11-13',
      '2026-11-14',
    ]);
  });
});

describe('ReconSourceCard — WRA-72 cash tolls', () => {
  it('shows green driver line and no No activity button', () => {
    const { rerender } = render(
      <ReconSourceCard
        weekKey="2026-11-09"
        source={{
          id: 'cash_tolls',
          label: 'Cash tolls',
          kind: 'driver_submitted',
          requirement: 'optional',
          status: 'received',
          coverage: Object.fromEntries(
            weekDayKeys('2026-11-09').map((d) => [d, 'covered']),
          ),
          rowCount: 0,
          amountMinor: 0,
        }}
        onAttestNone={() => {}}
      />,
    );
    expect(screen.getByText('None logged by the driver')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /No activity/i })).toBeNull();

    rerender(
      <ReconSourceCard
        weekKey="2026-11-09"
        source={{
          id: 'cash_tolls',
          label: 'Cash tolls',
          kind: 'driver_submitted',
          requirement: 'optional',
          status: 'received',
          coverage: { '2026-11-09': 'covered' },
          rowCount: 3,
          amountMinor: 82500,
        }}
        onAttestNone={() => {}}
      />,
    );
    expect(screen.getByText('3 cash tolls logged by driver · J$825')).toBeTruthy();
  });
});

describe('ReconSourceCard — attest beats data message', () => {
  it('shows conflict when coverage has covered_over_attest', () => {
    render(
      <ReconSourceCard
        weekKey="2026-11-09"
        source={{
          id: 'toll_topup',
          label: 'Tag account top-ups',
          requirement: 'required',
          status: 'received',
          coverage: { week: 'covered_over_attest' },
        }}
        onAttestNone={() => {}}
      />,
    );
    expect(screen.getByText('Marked no activity, but data arrived')).toBeTruthy();
  });
});

describe('ReconSourceCard — Uber activity timeline (optional)', () => {
  it('shows Optional, the day dots, and an Upload button that opens the Uber upload', async () => {
    const onUpload = vi.fn();
    const user = userEvent.setup();
    render(
      <ReconSourceCard
        weekKey="2026-10-26"
        source={{
          id: 'uber_activity_timeline',
          label: 'Uber activity timeline',
          requirement: 'optional',
          status: 'missing',
          coverage: { '2026-10-26': 'covered', '2026-10-27': 'covered' },
        }}
        onUpload={onUpload}
        onAttestNone={() => {}}
      />,
    );
    const card = screen.getByTestId('recon-source-uber_activity_timeline');
    expect(card.textContent).toMatch(/Uber activity timeline/);
    expect(card.textContent).toMatch(/Optional/);
    await user.click(screen.getByRole('button', { name: /^Upload$/ }));
    expect(onUpload).toHaveBeenCalledWith('uber_activity_timeline');
  });
});

describe('ReconSourceCard — Stitch tile', () => {
  it('a missing InDrive export: red chip, big upload box, empty days, approver skip', async () => {
    const onUpload = vi.fn();
    const onWaive = vi.fn();
    const user = userEvent.setup();
    render(
      <ReconSourceCard
        weekKey="2026-11-23"
        bigUpload
        canWaive
        source={{ id: 'indrive_trips', label: 'InDrive trip export', requirement: 'required', status: 'missing', coverage: {} }}
        onUpload={onUpload}
        onAttestNone={() => {}}
        onWaive={onWaive}
      />,
    );
    const card = screen.getByTestId('recon-source-indrive_trips');
    expect(card.dataset.tone).toBe('red');
    expect(screen.getByTestId('recon-source-chip').textContent).toBe('Missing');
    expect(screen.getByTestId('recon-source-upload-box').textContent).toMatch(/Add the InDrive trip export/);
    expect(card.textContent).toMatch(/Mon 23/);
    expect(card.textContent).toMatch(/0 of 7 days in/);
    await user.click(screen.getByRole('button', { name: /^Upload$/ }));
    expect(onUpload).toHaveBeenCalledWith('indrive_trips');
    await user.click(screen.getByRole('button', { name: /Skip this week \(approver\)/ }));
    expect(onWaive).toHaveBeenCalledWith('indrive_trips');
    expect(screen.getByRole('button', { name: /No activity on empty days \(all 7\)/ })).toBeTruthy();
  });

  it('a received Uber timeline: green chip, no raw status word, Replace file', async () => {
    const onUpload = vi.fn();
    const user = userEvent.setup();
    render(
      <ReconSourceCard
        weekKey="2026-11-23"
        source={{
          id: 'uber_activity_timeline',
          label: 'Uber activity timeline',
          requirement: 'optional',
          status: 'received',
          coverage: { '2026-11-24': 'covered', '2026-11-25': 'zero_attested' },
          lastUpload: { uploadedAt: '2026-11-30T11:44:00Z', fileName: 'timeline.csv', rowCount: 485, coverageStart: '2026-11-24', coverageEnd: '2026-11-29' },
        }}
        onUpload={onUpload}
      />,
    );
    expect(screen.getByTestId('recon-source-chip').textContent).toBe('Received');
    expect(screen.queryByText('received')).toBeNull();
    expect(screen.getByTestId('recon-source-uber_activity_timeline').textContent).toMatch(/1 day in · 1 marked no activity/);
    await user.click(screen.getByRole('button', { name: 'Replace file' }));
    expect(onUpload).toHaveBeenCalledWith('uber_activity_timeline');
  });
});

describe('ReconSourceCard — marked no activity', () => {
  it('offers Upload, not Replace file, when nothing was uploaded', () => {
    render(
      <ReconSourceCard
        weekKey="2026-11-23"
        source={{ id: 'indrive_trips', label: 'InDrive trip export', requirement: 'required', status: 'attested_none', coverage: {} }}
        onUpload={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: 'Upload' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Replace file' })).toBeNull();
  });
});
