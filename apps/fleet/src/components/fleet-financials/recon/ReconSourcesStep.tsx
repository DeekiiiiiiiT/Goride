import React, { useCallback, useRef, useState } from 'react';
import { AlertCircle, Bell, Check, CheckCircle2, Loader2, Minus, ShieldCheck, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import {
  coverageHasAttestDataConflict,
  formatCashTollsDriverWeekLine,
  formatIndriveLoggedDayLine,
  formatUploadReceiptLine,
  reconAttestDataConflictLine,
  roamFuelExternalCopy,
  sourceCardSubtitle,
  weekDayKeys,
} from '@roam/finance-core';
import { ReconApiError, type ReconRunPayload, type ReconRunSource } from '../../../services/reconApi';
import { RECON_WEEK_CHANGED_EVENT } from '../../../services/reconWeekContext';

type RefreshRun = (payload?: ReconRunPayload) => void | Promise<void>;
import { usePermissions } from '../../../hooks/usePermissions';
import { BusyLabel, btn, headingFont, helpCls, inputCls, labelCls, SettlePopup } from './reconLook';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip';
import { parseUberCsvFiles, saveUberFilesForWeek } from '../CloseWeekUberReimportDialog';
import { FuelCardSelfUploader } from './FuelCardSelfUploader';
import { IndriveUploadDialog } from './IndriveUploadDialog';
import { cn } from '../../ui/utils';
import { SOURCE_HELP, buildSourceParts, dayState, weekStripSummary } from './sourceParts';
import { ReconSourcesPartsDesk, type SourcesContinue } from './ReconSourcesParts';
import { api } from '../../../services/api';
import { useTollV2ImportReports } from './tolls-v2/step1/useTollV2ImportReports';
import { ReconTollV2SourceEnhancement } from './tolls-v2/step1/ReconTollV2SourceEnhancement';
import { countProblems, readProblemRows, reportForSource, tollFilesSummary, ttagPullProblems } from './tolls-v2/step1/tollV2ImportReportFormat';
import type { TollV2ImportReport, TollV2ImportReportRow } from './tolls-v2/step1/tollV2ImportTypes';
import { TollV2FixDriverDialog } from './tolls-v2/step1/dialogs/TollV2FixDriverDialog';
import { TollV2WhichCarDialog } from './tolls-v2/step1/dialogs/TollV2WhichCarDialog';
import { TollV2WhatWasReadDialog } from './tolls-v2/step1/dialogs/TollV2WhatWasReadDialog';
import {
  countRowsFromV2ImportResponse,
  registerTollV2WithRecon,
  type TollV2ReconSourceId,
} from '../../../utils/registerTollV2WithRecon';

function addBusyId(prev: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(prev);
  next.add(id);
  return next;
}

function removeBusyId(prev: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(prev);
  next.delete(id);
  return next;
}

function toastReconSourceError(err: unknown, onRefresh: RefreshRun, fallback: string) {
  if (err instanceof ReconApiError && err.status === 409) {
    // Done-test 9: nothing is saved; the week page shows "This week changed — Reload week".
    window.dispatchEvent(
      new CustomEvent(RECON_WEEK_CHANGED_EVENT, { detail: { code: /closed/i.test(err.message) ? 'WEEK_CLOSED' : 'WEEK_CHANGED' } }),
    );
    return;
  }
  const msg = err instanceof Error ? err.message : fallback;
  toast.error(msg);
}

function ActionTip({
  label,
  children,
}: {
  label: string;
  children: React.ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-xs text-left leading-relaxed">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

const BLOCKING = new Set(['missing', 'partial', 'waiting_external']);

const FLEET_UPLOAD_SOURCES = new Set([
  'toll_usage',
  'toll_topup',
  'fuel_card_self',
  'uber_bundle',
  'indrive_trips',
  // Opens the same Uber upload: the timeline is dropped in with the week's other Uber files.
  'uber_activity_timeline',
]);

/** Days still empty (gray) — only these should get attest_none. */
export function uncoveredDaysForSource(
  weekKey: string,
  coverage: Record<string, string> | undefined,
): string[] {
  return weekDayKeys(weekKey).filter((d) => {
    const v = coverage?.[d] ?? 'missing';
    return v !== 'covered' && v !== 'covered_over_attest' && v !== 'zero_attested';
  });
}

/** Short weekday labels (Mon, Tue…) for UTC YMD keys. */
export function formatUncoveredDayLabels(days: string[]): string {
  return days
    .map((ymd) => {
      const [y, m, d] = ymd.split('-').map(Number);
      if (!y || !m || !d) return ymd;
      return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', {
        weekday: 'short',
        timeZone: 'UTC',
      });
    })
    .join(', ');
}

export function attestNoneButtonLabel(uncoveredDays: string[]): string {
  if (uncoveredDays.length === 0) return 'No empty days';
  if (uncoveredDays.length === 7) return 'No activity on empty days (all 7)';
  const labels = formatUncoveredDayLabels(uncoveredDays);
  if (uncoveredDays.length <= 3) return `No activity on ${labels}`;
  return `No activity on ${uncoveredDays.length} empty days`;
}

/** Seven day pills, Mon 23 … Sun 29: green check = data, slate dash = marked no activity, dashed = nothing yet. */
export function WeekStrip({
  weekKey,
  coverage,
  showSummary = true,
}: {
  weekKey: string;
  coverage: Record<string, string>;
  showSummary?: boolean;
}) {
  const days = weekDayKeys(weekKey).map((d) => {
    const [y, m, day] = d.split('-').map(Number);
    const date = y && m && day ? new Date(Date.UTC(y, m - 1, day, 12)) : null;
    const weekday = date ? date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }) : d;
    return { key: d, weekday, label: date ? `${weekday} ${day}` : d, state: dayState(coverage[d]) };
  });
  return (
    <div className="space-y-2">
      <ol className="flex flex-wrap gap-2" aria-label="Days of the week" data-testid="recon-source-week-strip">
        {days.map((d) => (
          <li
            key={d.key}
            data-state={d.state}
            title={d.state === 'in' ? 'Has data' : d.state === 'none' ? 'Marked no activity' : 'Nothing yet'}
            className={cn(
              'inline-flex min-h-[32px] items-center gap-1 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold',
              d.state === 'in' && 'bg-[#d1fae5] text-[#047857] dark:bg-emerald-950/50 dark:text-emerald-300',
              d.state === 'none' && 'bg-[#f1f5f9] text-[#334155] dark:bg-slate-800 dark:text-slate-300',
              d.state === 'empty' && 'border-[1.5px] border-dashed border-[#cbd5e1] bg-white text-[#475569] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400',
            )}
          >
            {d.state === 'in' ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
            {d.state === 'none' ? <Minus className="h-3.5 w-3.5" aria-hidden /> : null}
            <span>{d.label}</span>
          </li>
        ))}
      </ol>
      {showSummary ? (
        <p className="text-[13px] font-semibold text-[#475569] dark:text-slate-400">
          {weekStripSummary(days.map((d) => ({ label: d.weekday, state: d.state })))}
        </p>
      ) : null}
    </div>
  );
}

function isRoamFuelWaiting(source: ReconRunSource): boolean {
  if (source.id === 'fuel_card_roam' && source.status === 'waiting_external') return true;
  return (
    source.kind === 'external_dependency'
    && source.status === 'missing'
    && source.requirement === 'required'
  );
}

function canShowUpload(
  source: ReconRunSource,
  canUploadExternalSources: boolean,
): boolean {
  void canUploadExternalSources;
  // RF-06: the Roam gas card file is never uploaded here — Roam's statement import in Fleet Admin
  // (Gas cards → Statement import) marks it received for every Roam-card fleet.
  return FLEET_UPLOAD_SOURCES.has(source.id);
}

/** Title of the big upload box, in plain words. */
const UPLOAD_BOX_TITLE: Record<string, string> = {
  uber_bundle: 'Add the Uber weekly reports',
  uber_activity_timeline: 'Add the Uber activity timeline',
  indrive_trips: 'Add the InDrive trip export',
  toll_usage: 'Add the tag account usage statement',
  toll_topup: 'Add the tag account top-ups',
  fuel_card_self: 'Add your fuel card statement',
};

/** These files get Replace file from the toll reader box instead. */
const TOLL_REPLACE_IDS = new Set(['uber_bundle', 'toll_usage', 'toll_topup']);

type ChipTone = 'green' | 'red' | 'amber' | 'slate' | 'blue';

const CHIP_TONE: Record<ChipTone, string> = {
  green: 'bg-[#d1fae5] text-[#047857]',
  red: 'bg-[#ffe4e6] text-[#be123c]',
  amber: 'bg-[#fef3c7] text-[#b45309]',
  slate: 'bg-[#f1f5f9] text-[#334155]',
  blue: 'bg-[#e0e7ff] text-[#4338ca]',
};

/** A rose / amber strip down the left edge only when the file still needs something (Stitch). */
const STRIP_TONE: Record<ChipTone, string> = {
  green: '',
  red: 'border-l-4 border-l-[#e11d48]',
  amber: 'border-l-4 border-l-[#d97706]',
  slate: '',
  blue: '',
};

function sourceChip(
  source: ReconRunSource,
  opts: { checking: boolean; roamWait: boolean },
): { tone: ChipTone; label: string } {
  if (opts.checking) return { tone: 'amber', label: 'Reading file…' };
  if (opts.roamWait) return { tone: 'amber', label: 'Waiting on Roam' };
  if (source.status === 'waived') return { tone: 'amber', label: 'Skipped by approver' };
  if (source.status === 'attested_none' && source.id === 'fuel_card_roam') return { tone: 'green', label: 'Not needed' };
  if (source.status === 'attested_none') return { tone: 'green', label: 'No activity' };
  if (source.status === 'received') {
    if (source.kind === 'native' && !source.lastUpload) return { tone: 'blue', label: 'Filled in by Roam' };
    return { tone: 'green', label: 'Received' };
  }
  if (source.requirement !== 'required') return { tone: 'slate', label: 'Nothing yet' };
  if (source.status === 'partial') return { tone: 'red', label: 'Some days missing' };
  return { tone: 'red', label: 'Missing' };
}

export function ReconSourceCard({
  source,
  weekKey,
  onUpload,
  onAttestNone,
  onWaive,
  onRemindRoam,
  remindBusy,
  attestBusy,
  canUploadExternalSources = false,
  canWaive = false,
  pendingUnits = 0,
  bigUpload = false,
  children,
}: {
  /** Extra content shown inside the card (toll v2 file results). */
  children?: React.ReactNode;
  source: ReconRunSource;
  weekKey: string;
  onUpload?: (sourceId: string) => void;
  onAttestNone?: (sourceId: string, days: string[]) => void;
  onWaive?: (sourceId: string) => void;
  onRemindRoam?: (sourceId: string) => void;
  remindBusy?: boolean;
  attestBusy?: boolean;
  canUploadExternalSources?: boolean;
  /** R3-09: waive is approver-only. */
  canWaive?: boolean;
  /** WRA-70: while the calculator is still publishing after an upload. */
  pendingUnits?: number;
  /** The only required file of its part: Upload sits in a large dashed box (Stitch part 2). */
  bigUpload?: boolean;
}) {
  const needsAction = BLOCKING.has(source.status) || isRoamFuelWaiting(source);
  const checkingAfterUpload =
    Boolean(source.lastUpload)
    && BLOCKING.has(source.status)
    && (pendingUnits ?? 0) > 0;
  const roamWait = isRoamFuelWaiting(source);
  const roamCopy = roamWait ? roamFuelExternalCopy(weekKey) : null;
  const showUpload = needsAction && onUpload && canShowUpload(source, canUploadExternalSources);
  const showWaive =
    canWaive &&
    needsAction &&
    onWaive &&
    source.requirement === 'required' &&
    !roamWait &&
    BLOCKING.has(source.status);
  const uploadLabel =
    source.id === 'uber_bundle' || source.id === 'indrive_trips' || source.id === 'uber_activity_timeline'
      ? 'Upload'
      : 'Upload statement';
  const uncoveredDays = uncoveredDaysForSource(weekKey, source.coverage);
  const attestLabel = attestNoneButtonLabel(uncoveredDays);
  const uncoveredLabels = formatUncoveredDayLabels(uncoveredDays);
  const receiptLine = source.lastUpload ? formatUploadReceiptLine(source.lastUpload) : null;
  const attestConflict = coverageHasAttestDataConflict(source.coverage);
  const statusLine = sourceCardSubtitle({
    status: source.status,
    lastUpload: source.lastUpload,
    uncoveredDayLabels: uncoveredLabels || null,
    pendingUnits: pendingUnits ?? 0,
  });
  const cashTollsLine =
    source.id === 'cash_tolls' && source.status === 'received'
      ? formatCashTollsDriverWeekLine(source.rowCount ?? 0, source.amountMinor)
      : null;
  // The chip already says received / missing; only upload notes and the cash tolls line add to it.
  const extraLine = cashTollsLine ?? (statusLine && /^Uploaded/.test(statusLine) ? statusLine : null);
  const attestTip =
    uncoveredDays.length === 0
      ? 'Every day already has activity or was marked empty.'
      : `Marks only the empty (gray) days as no activity: ${formatUncoveredDayLabels(uncoveredDays)}. Green days with data are left alone.`;
  const chip = sourceChip(source, { checking: checkingAfterUpload, roamWait });
  const help =
    source.id === 'fuel_card_roam' && source.status === 'attested_none'
      ? 'No money was on the Roam card this week, so Roam sends no statement.'
      : SOURCE_HELP[source.id];
  const showAttest =
    source.requirement !== 'not_applicable'
    && Boolean(onAttestNone)
    // RF-06: nobody marks the Roam fuel card "no activity" — Roam's statement covers it.
    && source.id !== 'fuel_card_roam'
    && source.id !== 'cash_tolls'
    && uncoveredDays.length > 0;
  const uploadTitle = UPLOAD_BOX_TITLE[source.id] ?? `Add the ${source.label} file`;

  const uploadButton = showUpload ? (
    <ActionTip label={`Upload the ${source.label} file for this Monday–Sunday week so the source can be marked received.`}>
      <button type="button" className={btn.primary} onClick={() => onUpload!(source.id)}>
        <UploadCloud className="h-4 w-4" aria-hidden />
        {uploadLabel}
      </button>
    </ActionTip>
  ) : null;

  return (
    <article
      className={cn(
        'rounded-[20px] border border-[#e9ecf5] bg-white p-4 md:p-5 dark:border-slate-800 dark:bg-slate-900',
        STRIP_TONE[chip.tone],
      )}
      data-testid={`recon-source-${source.id}`}
      data-tone={chip.tone}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className='text-[17px] font-bold text-[#0b1026] dark:text-slate-50' style={headingFont}>{source.label}</h3>
            <span className="rounded-full bg-[#f1f5f9] px-2.5 py-0.5 text-[13px] font-semibold text-[#334155] dark:bg-slate-800 dark:text-slate-300">
              {source.requirement === 'required' ? 'Required' : 'Optional'}
            </span>
            <span
              className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold', CHIP_TONE[chip.tone])}
              data-testid="recon-source-chip"
            >
              {chip.tone === 'amber' && checkingAfterUpload ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
              ) : chip.tone === 'green' ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
              ) : chip.tone === 'red' ? (
                <AlertCircle className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
              )}
              {chip.label}
            </span>
          </div>
          {help ? (
            <p
              className={cn(
                'text-[14px] leading-5',
                source.id === 'fuel_card_roam' ? 'font-medium text-[#4338ca] dark:text-indigo-300' : 'text-[#475569] dark:text-slate-400',
              )}
            >
              {help}
            </p>
          ) : null}
          {roamCopy ? (
            <p className={cn('text-[13px] font-medium', roamCopy.isOverdue ? 'text-[#b45309]' : 'text-[#475569] dark:text-slate-400')}>
              {roamCopy.statusLine}
            </p>
          ) : source.id === 'fuel_card_roam' && source.status === 'received' ? (
            <p className="text-[13px] font-medium text-[#059669]">Received from Roam</p>
          ) : attestConflict ? (
            <p className="text-[13px] font-medium text-[#059669]">{reconAttestDataConflictLine()}</p>
          ) : null}
          {receiptLine ? (
            <p className="break-all text-[13px] text-[#0b1026] dark:text-slate-100" data-testid="recon-source-upload-receipt">
              {receiptLine}
            </p>
          ) : null}
          {extraLine && !roamCopy ? (
            <p
              className={cn(
                'text-[13px] font-medium',
                cashTollsLine ? 'text-[#059669]' : checkingAfterUpload ? 'text-[#b45309]' : 'text-[#475569] dark:text-slate-400',
              )}
            >
              {extraLine}
            </p>
          ) : null}
          {source.id === 'indrive_trips' && source.loggedDays?.length
            ? source.loggedDays.map((day) => (
              <p
                key={day.day}
                className="text-[13px] text-[#475569] dark:text-slate-400"
                data-testid="recon-source-indrive-logged-day"
              >
                {formatIndriveLoggedDayLine(day)}
              </p>
            ))
            : null}
        </div>
      </div>

      <div className="mt-4">
        <WeekStrip weekKey={weekKey} coverage={source.coverage ?? {}} />
      </div>

      {needsAction && bigUpload && uploadButton ? (
        <div
          className="mt-4 flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-[#c7cde0] bg-[#fafbff] px-4 py-8 text-center dark:border-slate-700 dark:bg-slate-900/60"
          data-testid="recon-source-upload-box"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5] dark:bg-indigo-950 dark:text-indigo-300" aria-hidden>
            <UploadCloud className="h-6 w-6" />
          </span>
          <p className='text-[16px] font-bold text-[#0b1026] dark:text-slate-100' style={headingFont}>{uploadTitle}</p>
          <p className="text-[13px] text-[#475569] dark:text-slate-400">CSV file · Monday to Sunday</p>
          <div className="mt-2">{uploadButton}</div>
        </div>
      ) : null}

      {needsAction ? (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {roamWait && onRemindRoam ? (
            <ActionTip label="Sends a reminder that this week’s Roam Fuels / Gas Card statement is still outstanding.">
              <button
                type="button"
                className={btn.secondary}
                disabled={remindBusy}
                onClick={() => onRemindRoam(source.id)}
              >
                {remindBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Bell className="h-4 w-4" aria-hidden />
                )}
                Remind Roam
              </button>
            </ActionTip>
          ) : null}
          {!bigUpload ? uploadButton : null}
          {showAttest ? (
            <ActionTip label={attestTip}>
              <button
                type="button"
                className={btn.secondary}
                disabled={attestBusy}
                onClick={() => onAttestNone!(source.id, uncoveredDays)}
              >
                {attestBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {attestLabel}
              </button>
            </ActionTip>
          ) : null}
          {showWaive ? (
            <ActionTip label="Approver-only: skip this required source for the week with a written reason. Unlocks later steps without an upload; leave an audit trail as waived.">
              <button
                type="button"
                className={btn.secondary}
                onClick={() => onWaive!(source.id)}
              >
                <ShieldCheck className="h-4 w-4" aria-hidden />
                Skip this week (approver)
              </button>
            </ActionTip>
          ) : null}
        </div>
      ) : null}
      {!needsAction && onUpload && canShowUpload(source, canUploadExternalSources) && !TOLL_REPLACE_IDS.has(source.id) ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className={btn.secondary}
            onClick={() => onUpload(source.id)}
          >
            {source.lastUpload ? 'Replace file' : 'Upload'}
          </button>
        </div>
      ) : null}
      {needsAction && bigUpload && showAttest && source.id === 'indrive_trips' ? (
        <p className="mt-2 text-[13px] text-[#475569] dark:text-slate-400">No InDrive work this week? Mark the empty days instead of uploading.</p>
      ) : null}
      {children}
    </article>
  );
}

/** Week overview on the last card: one row per required file, seven day pills. */
function WeekGrid({ weekKey, sources }: { weekKey: string; sources: ReconRunSource[] }) {
  const keys = weekDayKeys(weekKey);
  const heads = keys.map((d) => {
    const [y, m, day] = d.split('-').map(Number);
    const wd = new Date(Date.UTC(y, m - 1, day, 12)).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    return `${wd} ${day}`;
  });
  return (
    <div className="overflow-x-auto rounded-2xl border border-[#e9ecf5] bg-white dark:border-slate-800 dark:bg-slate-900" data-testid="recon-sources-week-grid">
      <table className="w-full min-w-[560px] text-left">
        <thead className="bg-[#f8f9fe] dark:bg-slate-800/60">
          <tr>
            <th className="px-4 py-3 text-[13px] font-semibold text-[#475569] dark:text-slate-400">Required file</th>
            {heads.map((h) => (
              <th key={h} className="px-1 py-3 text-center text-[13px] font-semibold text-[#475569] dark:text-slate-400">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sources.map((s) => (
            <tr key={s.id} className="border-t border-[#e9ecf5] dark:border-slate-800">
              <td className="px-4 py-3 text-[14px] text-[#0b1026] dark:text-slate-100">{s.label}</td>
              {keys.map((d) => {
                const st = dayState(s.coverage?.[d]);
                return (
                  <td key={d} className="px-1 py-3">
                    <span
                      data-state={st}
                      className={cn(
                        'mx-auto flex h-7 w-7 items-center justify-center rounded-full',
                        st === 'in' && 'bg-[#d1fae5] text-[#047857]',
                        st === 'none' && 'bg-[#f1f5f9] text-[#475569]',
                        st === 'empty' && 'border border-dashed border-[#cbd5e1]',
                      )}
                    >
                      {st === 'in' ? <Check className="h-3.5 w-3.5" aria-label="Has data" /> : null}
                      {st === 'none' ? <Minus className="h-3.5 w-3.5" aria-label="Marked no activity" /> : null}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReconSourcesStep({
  run,
  onRefresh,
  continueAction = null,
}: {
  run: ReconRunPayload;
  onRefresh: RefreshRun;
  /** "Continue to …" on the last card (the page's own Continue is hidden on this step). */
  continueAction?: SourcesContinue | null;
}) {
  const { can } = usePermissions();
  const canUploadExternalSources = can('recon.external_sources');
  const canWaive = can('recon.approve');
  const weekKey = run.run.weekKey;
  // Toll files go through the new toll upload only (the old toll import is removed).
  const importReportsQuery = useTollV2ImportReports(weekKey, true);
  const importReports = importReportsQuery.data ?? [];
  const [fuelModalOpen, setFuelModalOpen] = useState(false);
  const [fuelSourceId, setFuelSourceId] = useState<'fuel_card_self' | 'fuel_card_roam'>('fuel_card_self');
  /** Upload on an Uber card opens the device's file window straight away; the picked files save at once. */
  const uberFileInputRef = useRef<HTMLInputElement>(null);
  /** Which Uber card the picked files came from (its card shows "Reading files…"). */
  const [uberBusySource, setUberBusySource] = useState<'uber_bundle' | 'uber_activity_timeline' | null>(null);
  const pendingUberSourceRef = useRef<'uber_bundle' | 'uber_activity_timeline'>('uber_bundle');
  const [indriveOpen, setIndriveOpen] = useState(false);
  const [attestBusyIds, setAttestBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [waiveSourceId, setWaiveSourceId] = useState<string | null>(null);
  const [waiveReason, setWaiveReason] = useState('');
  const [waiveBusy, setWaiveBusy] = useState(false);
  const [remindSourceId, setRemindSourceId] = useState<string | null>(null);
  const tollFileInputRef = useRef<HTMLInputElement>(null);
  const pendingTollSourceRef = useRef<TollV2ReconSourceId | null>(null);
  const [tollUploadBusy, setTollUploadBusy] = useState(false);
  const [uberTollError, setUberTollError] = useState<string | null>(null);
  const [uberTollFiles, setUberTollFiles] = useState<{
    paymentsTransaction?: File;
    tripActivity?: File;
  } | null>(null);
  const [fixedProblemKeys, setFixedProblemKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [whatReadReport, setWhatReadReport] = useState<TollV2ImportReport | null>(null);
  const [fixDriverRow, setFixDriverRow] = useState<TollV2ImportReportRow | null>(null);
  const [whichCarRow, setWhichCarRow] = useState<TollV2ImportReportRow | null>(null);
  // The reader's unknown driver / car rows from each file's latest upload (never saved: the file isn't kept).
  const readProblemsKey = `toll-v2-read-problems:${weekKey}`;
  const [readProblems, setReadProblemsState] = useState<Partial<Record<string, TollV2ImportReportRow[]>>>(() => {
    try {
      const raw = sessionStorage.getItem(readProblemsKey);
      return raw ? (JSON.parse(raw) as Partial<Record<string, TollV2ImportReportRow[]>>) : {};
    } catch {
      return {};
    }
  });
  // Kept for this browser session only (the file itself isn't kept), so a reload doesn't hide rows still to fix.
  const setReadProblems = useCallback(
    (
      update: (
        prev: Partial<Record<string, TollV2ImportReportRow[]>>,
      ) => Partial<Record<string, TollV2ImportReportRow[]>>,
    ) => {
      setReadProblemsState((prev) => {
        const next = update(prev);
        try {
          sessionStorage.setItem(readProblemsKey, JSON.stringify(next));
        } catch {
          /* storage unavailable: rows still show until the page is left */
        }
        return next;
      });
    },
    [readProblemsKey],
  );

  const applicable = run.sources.filter((s) => s.requirement !== 'not_applicable');
  const tollSummary = tollFilesSummary(applicable, importReports, readProblems);
  const pendingUnits = run.calculator?.pendingUnits ?? 0;
  const problemsBySource: Record<string, number> = {};
  for (const id of ['toll_usage', 'toll_topup', 'uber_bundle']) {
    problemsBySource[id] =
      countProblems(reportForSource(importReports, id)) +
      (readProblems[id]?.length ?? 0) +
      ttagPullProblems(applicable.find((s) => s.id === id)?.lastUpload);
  }
  const parts = buildSourceParts(applicable, problemsBySource, pendingUnits);

  const runTollV2Import = useCallback(
    async (opts: {
      kind: 'tag_statement' | 'topups' | 'uber';
      sourceId: TollV2ReconSourceId;
      file: File;
      paymentsTransaction?: File;
      tripActivity?: File;
    }) => {
      const commandId = crypto.randomUUID();
      setTollUploadBusy(true);
      try {
        const res = await api.importTollFileV2({
          kind: opts.kind,
          commandId,
          file: opts.file,
          paymentsTransaction: opts.paymentsTransaction,
          tripActivity: opts.tripActivity,
        });
        const rawProblems = (res as { problems?: Parameters<typeof readProblemRows>[0] }).problems ?? [];
        const problems = readProblemRows(rawProblems);
        setReadProblems((prev) => ({ ...prev, [opts.sourceId]: problems }));
        const rowsCommitted = countRowsFromV2ImportResponse(
          res as { imports?: Array<{ rows?: number; counts?: Record<string, number> }> },
        );
        const importedSomething = ((res as { imports?: unknown[] }).imports?.length ?? 0) > 0;
        // Every row refused: the week must not count this file as received.
        // (rawProblems: the list shown on screen keeps only the fixable driver / plate rows.)
        if (!importedSomething && rawProblems.length > 0) {
          const first = rawProblems[0]?.reason ? ` First: row ${rawProblems[0].row ?? '?'} — ${rawProblems[0].reason}.` : '';
          throw new Error(
            `No rows read from ${opts.file.name} — all ${rawProblems.length} were refused.${first}`,
          );
        }
        await registerTollV2WithRecon({
          batchId: commandId,
          sourceId: opts.sourceId,
          weekKey,
          rowsCommitted,
          fileName: opts.file.name,
        });
        await importReportsQuery.refetch();
        await onRefresh();
        // The file was read again: rows fixed before this read are now in (or listed again if still wrong).
        setFixedProblemKeys(new Set());
        toast.success('Toll file read');
        setUberTollError(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Toll import failed';
        if (opts.sourceId === 'uber_bundle') setUberTollError(msg);
        else toast.error(msg);
        throw err;
      } finally {
        setTollUploadBusy(false);
      }
    },
    [importReportsQuery, onRefresh, setReadProblems, weekKey],
  );

  const triggerUberFilePicker = (sourceId: 'uber_bundle' | 'uber_activity_timeline') => {
    if (uberBusySource) return;
    pendingUberSourceRef.current = sourceId;
    uberFileInputRef.current?.click();
  };

  const triggerTollFilePicker = (sourceId: TollV2ReconSourceId) => {
    pendingTollSourceRef.current = sourceId;
    tollFileInputRef.current?.click();
  };

  const onTollFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const sourceId = pendingTollSourceRef.current;
    e.target.value = '';
    pendingTollSourceRef.current = null;
    if (!file || !sourceId || sourceId === 'uber_bundle') return;
    const kind = sourceId === 'toll_topup' ? 'topups' : 'tag_statement';
    try {
      await runTollV2Import({ kind, sourceId, file });
    } catch {
      /* toast handled */
    }
  };

  const runUberTollFollowUp = useCallback(
    async (files: { paymentsTransaction?: File; tripActivity?: File }) => {
      setUberTollFiles(files);
      const main = files.tripActivity ?? files.paymentsTransaction;
      if (!main) return;
      try {
        await runTollV2Import({
          kind: 'uber',
          sourceId: 'uber_bundle',
          file: main,
          paymentsTransaction: files.paymentsTransaction,
          tripActivity: files.tripActivity,
        });
      } catch {
        /* uberTollError set */
      }
    },
    [runTollV2Import],
  );

  const remindRoam = async (sourceId: string) => {
    if (remindSourceId === sourceId) return;
    setRemindSourceId(sourceId);
    try {
      const { requestExternalSource } = await import('../../../services/reconApi');
      const payload = await requestExternalSource(
        run.run.serviceLine as 'rideshare',
        weekKey,
        sourceId,
        { expectedVersion: run.run.version },
      );
      setRemindSourceId(null);
      void onRefresh(payload);
    } catch (err) {
      setRemindSourceId(null);
      toastReconSourceError(err, onRefresh, 'Could not send reminder');
    }
  };

  const openUpload = (sourceId: string) => {
    if (sourceId === 'toll_usage' || sourceId === 'toll_topup') {
      triggerTollFilePicker(sourceId);
      return;
    }
    if (sourceId === 'fuel_card_self') {
      setFuelSourceId('fuel_card_self');
      setFuelModalOpen(true);
      return;
    }
    if (sourceId === 'fuel_card_roam' && canUploadExternalSources) {
      setFuelSourceId('fuel_card_roam');
      setFuelModalOpen(true);
      return;
    }
    if (sourceId === 'uber_bundle' || sourceId === 'uber_activity_timeline') {
      triggerUberFilePicker(sourceId);
      return;
    }
    if (sourceId === 'indrive_trips') {
      setIndriveOpen(true);
    }
  };

  const submitAttestNone = async (sourceId: string, days: string[]) => {
    if (attestBusyIds.has(sourceId) || !days.length) return;
    setAttestBusyIds((prev) => addBusyId(prev, sourceId));
    try {
      const { attestSourceNone } = await import('../../../services/reconApi');
      const payload = await attestSourceNone(
        run.run.serviceLine as 'rideshare',
        weekKey,
        sourceId,
        {
          // Only empty (gray) days — never overwrite days that already have activity.
          days,
          reason:
            days.length === 7
              ? 'No activity this week'
              : `No activity on ${formatUncoveredDayLabels(days)}`,
          expectedVersion: run.run.version,
        },
      );
      // Clear busy as soon as POST returns; refetch only re-confirms setQueryData.
      setAttestBusyIds((prev) => removeBusyId(prev, sourceId));
      void onRefresh(payload);
    } catch (err) {
      setAttestBusyIds((prev) => removeBusyId(prev, sourceId));
      toastReconSourceError(err, onRefresh, 'Could not attest no activity');
    }
  };

  const submitWaive = async () => {
    if (!waiveSourceId || !waiveReason.trim() || waiveBusy) return;
    setWaiveBusy(true);
    try {
      const { waiveSource } = await import('../../../services/reconApi');
      const payload = await waiveSource(run.run.serviceLine as 'rideshare', weekKey, waiveSourceId, {
        reason: waiveReason.trim(),
        expectedVersion: run.run.version,
      });
      setWaiveSourceId(null);
      setWaiveReason('');
      setWaiveBusy(false);
      void onRefresh(payload);
    } catch (err) {
      setWaiveBusy(false);
      toastReconSourceError(err, onRefresh, 'Could not waive source');
    }
  };

  const onUberFilesPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (picked.length === 0 || uberBusySource) return;
    setUberBusySource(pendingUberSourceRef.current);
    try {
      const files = await parseUberCsvFiles(picked);
      if (files.length === 0) return;
      const { timelineLines } = await saveUberFilesForWeek(files, weekKey, {
        onUberFilesForToll: (tollFiles) => runUberTollFollowUp(tollFiles),
      });
      for (const line of timelineLines) if (!line.ok) toast.error(line.message, { duration: 15000 });
      await onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Uber upload failed');
    } finally {
      setUberBusySource(null);
    }
  };

  return (
    <div className="space-y-4">
      <ReconSourcesPartsDesk
        parts={parts}
        weekKey={weekKey}
        problemsBySource={problemsBySource}
        onRemindRoam={(id) => void remindRoam(id)}
        remindBusyId={remindSourceId}
        continueAction={continueAction}
        weekGrid={(sources) => <WeekGrid weekKey={weekKey} sources={sources} />}
        tollStrip={
          tollSummary.total > 0 ? (
            <div
              className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-[#f5f6fe] px-4 py-3 text-[14px] text-[#0b1026] dark:bg-slate-800/60 dark:text-slate-100"
              data-testid="recon-sources-toll-strip"
            >
              <span>
                {tollSummary.received} of {tollSummary.total} toll files received
              </span>
              <span className="text-[#cbd5e1]">·</span>
              {tollSummary.problems > 0 ? (
                <span className="font-medium text-[#b45309]">
                  {tollSummary.problems} {tollSummary.problems === 1 ? 'row needs' : 'rows need'} a fix
                </span>
              ) : (
                <span className="text-[#059669]">No problems in the last read</span>
              )}
              {tollUploadBusy ? (
                <span className="ml-auto flex items-center gap-2 text-[13px] text-[#475569] dark:text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Reading file…
                </span>
              ) : null}
            </div>
          ) : null
        }
        renderSource={(source, { bigUpload }) => (
          <ReconSourceCard
            source={source}
            weekKey={weekKey}
            onUpload={openUpload}
            onAttestNone={(id, days) => void submitAttestNone(id, days)}
            onWaive={(id) => setWaiveSourceId(id)}
            onRemindRoam={(id) => void remindRoam(id)}
            remindBusy={remindSourceId === source.id}
            attestBusy={attestBusyIds.has(source.id)}
            canUploadExternalSources={canUploadExternalSources}
            canWaive={canWaive}
            pendingUnits={pendingUnits}
            bigUpload={bigUpload}
          >
            <ReconTollV2SourceEnhancement
              source={source}
              reports={importReports}
              uberTollError={source.id === 'uber_bundle' ? uberTollError : null}
              fixedKeys={fixedProblemKeys}
              readProblems={readProblems[source.id] ?? []}
              onReplace={() => {
                if (source.id === 'uber_bundle') {
                  triggerUberFilePicker('uber_bundle');
                  return;
                }
                triggerTollFilePicker(source.id === 'toll_topup' ? 'toll_topup' : 'toll_usage');
              }}
              onSeeRead={(r) => setWhatReadReport(r)}
              onFixDriver={(row) => setFixDriverRow(row)}
              onWhichCar={(row) => setWhichCarRow(row)}
              onRetryUberToll={
                source.id === 'uber_bundle' && uberTollFiles
                  ? () => void runUberTollFollowUp(uberTollFiles)
                  : undefined
              }
              onUploadAgain={() => {
                if (source.id === 'uber_bundle') {
                  triggerUberFilePicker('uber_bundle');
                  return;
                }
                triggerTollFilePicker(source.id === 'toll_topup' ? 'toll_topup' : 'toll_usage');
              }}
            />
            {source.id === uberBusySource ? (
              <p
                className="mt-3 flex items-center gap-2 text-[13px] font-medium text-[#b45309]"
                data-testid="recon-uber-upload-busy"
              >
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Reading Uber files…
              </p>
            ) : null}
          </ReconSourceCard>
        )}
      />

      <input
        ref={tollFileInputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => void onTollFilePicked(e)}
      />
      <input
        ref={uberFileInputRef}
        type="file"
        accept=".csv,text/csv"
        multiple
        className="hidden"
        data-testid="recon-uber-file-input"
        onChange={(e) => void onUberFilesPicked(e)}
      />

      {(
        <>
          <TollV2WhatWasReadDialog
            open={!!whatReadReport}
            onOpenChange={(o) => !o && setWhatReadReport(null)}
            report={whatReadReport}
            onFixDriver={(row) => {
              setWhatReadReport(null);
              setFixDriverRow(row);
            }}
            onWhichCar={(row) => {
              setWhatReadReport(null);
              setWhichCarRow(row);
            }}
          />
          <TollV2FixDriverDialog
            open={!!fixDriverRow}
            onOpenChange={(o) => !o && setFixDriverRow(null)}
            problemRow={fixDriverRow}
            onSaved={() => {
              if (fixDriverRow) {
                setFixedProblemKeys((prev) => new Set(prev).add(problemKey(fixDriverRow)));
              }
              void importReportsQuery.refetch();
            }}
          />
          <TollV2WhichCarDialog
            open={!!whichCarRow}
            onOpenChange={(o) => !o && setWhichCarRow(null)}
            problemRow={whichCarRow}
            onSaved={() => {
              if (whichCarRow) {
                setFixedProblemKeys((prev) => new Set(prev).add(problemKey(whichCarRow)));
              }
              void importReportsQuery.refetch();
            }}
          />
        </>
      )}

      {indriveOpen ? (
        <IndriveUploadDialog
          open={indriveOpen}
          onOpenChange={setIndriveOpen}
          weekLabel={weekKey}
          weekKey={weekKey}
          onImported={async () => {
            await onRefresh();
          }}
        />
      ) : null}

      <FuelCardSelfUploader
        isOpen={fuelModalOpen}
        onClose={() => setFuelModalOpen(false)}
        weekKey={weekKey}
        sourceId={fuelSourceId}
        onSuccess={() => {
          setFuelModalOpen(false);
          void onRefresh();
        }}
      />

      <SettlePopup
        open={!!waiveSourceId}
        onOpenChange={(o) => {
          if (!o && !waiveBusy) setWaiveSourceId(null);
        }}
        title="Waive required source"
        description="Approver only. Skips this required source for the week. Write why, so the close can be checked later."
        footer={
          <>
            <button type="button" className={btn.secondary} onClick={() => setWaiveSourceId(null)} disabled={waiveBusy}>
              Cancel
            </button>
            <button
              type="button"
              className={btn.primary}
              disabled={waiveBusy || !waiveReason.trim()}
              onClick={() => void submitWaive()}
            >
              <BusyLabel busy={waiveBusy}>Waive source</BusyLabel>
            </button>
          </>
        }
      >
        <div>
          <label htmlFor="recon-waive-reason" className={labelCls}>
            Reason
          </label>
          <textarea
            id="recon-waive-reason"
            value={waiveReason}
            onChange={(e) => setWaiveReason(e.target.value)}
            placeholder="e.g. Provider export delayed; using attested zero-activity days"
            rows={4}
            className={cn(inputCls, '!h-auto min-h-[112px] py-3')}
          />
          <p className={helpCls}>The week shows this source as skipped by an approver.</p>
        </div>
      </SettlePopup>
    </div>
  );
}

function problemKey(row: TollV2ImportReportRow): string {
  return `${row.row ?? ''}:${row.ref ?? ''}:${row.status ?? ''}`;
}
