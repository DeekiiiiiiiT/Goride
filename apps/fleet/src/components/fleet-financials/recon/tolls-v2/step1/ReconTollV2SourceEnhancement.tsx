import React from 'react';
import { AlertTriangle, Info, UploadCloud } from 'lucide-react';
import type { ReconRunSource } from '../../../../../services/reconApi';
import { btn } from '../../reconLook';
import type { TollV2ImportReport } from './tollV2ImportTypes';
import {
  closedWeekNote,
  closedWeekRows,
  countProblems,
  importRowStatusLabel,
  problemRows,
  reportForSource,
  resultLineForKind,
  ttagPullLine,
  ttagPullProblems,
} from './tollV2ImportReportFormat';
import type { TollV2ImportReportRow } from './tollV2ImportTypes';

const TOLL_SOURCE_IDS = new Set(['toll_usage', 'toll_topup', 'uber_bundle']);

export function ReconTollV2SourceEnhancement({
  source,
  reports,
  uberTollError,
  onReplace,
  onSeeRead,
  onFixDriver,
  onWhichCar,
  onRetryUberToll,
  onUploadAgain,
  fixedKeys,
  readProblems = [],
}: {
  source: ReconRunSource;
  reports: TollV2ImportReport[];
  uberTollError?: string | null;
  onReplace: () => void;
  onSeeRead: (report: TollV2ImportReport) => void;
  onFixDriver: (row: TollV2ImportReportRow) => void;
  onWhichCar: (row: TollV2ImportReportRow) => void;
  onRetryUberToll?: () => void;
  onUploadAgain?: () => void;
  fixedKeys: ReadonlySet<string>;
  /** The latest upload's reader problems (unknown driver / car), which are never saved. */
  readProblems?: TollV2ImportReportRow[];
}) {
  if (!TOLL_SOURCE_IDS.has(source.id)) return null;

  const report = reportForSource(reports, source.id);
  // A pulled week shows the week's own totals: an import report covers one pull, not the week.
  const pulledLine = ttagPullLine(source.id, source.lastUpload);
  const resultLine = pulledLine ?? resultLineForKind(
    source.id === 'toll_usage' ? 'tag_statement' : source.id === 'toll_topup' ? 'topups' : 'uber',
    report,
  );
  const problems = [...problemRows(report), ...readProblems].filter((r) => !fixedKeys.has(problemKey(r)));
  const problemCount = countProblems(report) + readProblems.length + ttagPullProblems(source.lastUpload);

  const closedRows = closedWeekRows(report);

  const showResult = source.status === 'received' || report || readProblems.length > 0;
  const showFixed = fixedKeys.size > 0 && Boolean(onUploadAgain);
  if (!uberTollError && !showResult && problems.length === 0 && !showFixed) return null;

  return (
    <div className="mt-4 space-y-3 border-t border-[#e9ecf5] pt-4 dark:border-slate-800">
      {uberTollError ? (
        <div className="rounded-2xl border border-[#fecdd3] bg-[#fff1f2] p-4 text-[14px] text-[#be123c] dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
          <p>{uberTollError}</p>
          {onRetryUberToll ? (
            <button type="button" className={`${btn.primary} mt-3`} onClick={onRetryUberToll}>
              Try the toll import again
            </button>
          ) : null}
        </div>
      ) : null}

      {/* P3-R4: a received file always offers "Replace file", even when no toll rows were saved
          (e.g. every row needed a fix), so the person can upload it again after fixing. */}
      {showResult ? (
        <div className="rounded-2xl border border-[#e9ecf5] bg-[#f8f9fe] p-4 dark:border-slate-800 dark:bg-slate-800/60">
          <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{resultLine ?? 'No toll rows read from the last file yet'}</p>
          {problemCount > 0 ? (
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#fef3c7] px-2.5 py-0.5 text-[13px] font-semibold text-[#b45309]">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
              {problemCount} {problemCount === 1 ? 'row' : 'rows'} couldn&apos;t be used
            </span>
          ) : null}
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {report ? (
              <button type="button" className={btn.secondary} onClick={() => onSeeRead(report)}>
                See what was read
              </button>
            ) : null}
            <button type="button" className={btn.secondary} onClick={onReplace}>
              {pulledLine ? 'Upload a file instead' : 'Replace file'}
            </button>
          </div>
        </div>
      ) : null}

      {problems.length > 0 ? (
        <ul className="space-y-2 text-[14px]">
          {problems.slice(0, 5).map((row, idx) => (
            <li
              key={problemKey(row)}
              className="flex flex-col gap-2 rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-amber-900 dark:bg-amber-950/30"
            >
              <span className="text-[#b45309] dark:text-amber-300">
                Row {row.row ?? idx + 1} · {importRowStatusLabel(row).replace('Problem: ', '')}
              </span>
              <span className="flex flex-col gap-2 sm:flex-row">
                {String(row.reason ?? '').includes('driver') || row.status === 'unknown_driver' ? (
                  <button type="button" className={btn.secondary} onClick={() => onFixDriver(row)}>
                    Fix driver
                  </button>
                ) : null}
                {String(row.reason ?? '').includes('plate') ||
                String(row.reason ?? '').includes('vehicle') ||
                row.status === 'unknown_plate' ? (
                  <button type="button" className={btn.secondary} onClick={() => onWhichCar(row)}>
                    Which car?
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {closedRows.length > 0 ? (
        <ul className="space-y-1.5 text-[14px] text-[#475569] dark:text-slate-400">
          {closedRows.slice(0, 5).map((row) => (
            <li key={problemKey(row)} className="flex items-start gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {closedWeekNote(row)}
            </li>
          ))}
          {closedRows.length > 5 ? <li className="pl-6">And {closedRows.length - 5} more from closed weeks.</li> : null}
        </ul>
      ) : null}

      {fixedKeys.size > 0 && onUploadAgain ? (
        <div className="rounded-2xl border border-[#a7f3d0] bg-[#ecfdf5] p-4 text-[14px] text-[#047857] dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
          <p>Fixed — upload the file again to read these rows</p>
          <button type="button" className={`${btn.primary} mt-3`} onClick={onUploadAgain}>
            <UploadCloud className="h-4 w-4" aria-hidden />
            Upload the file again
          </button>
        </div>
      ) : null}
    </div>
  );
}

function problemKey(row: TollV2ImportReportRow): string {
  return `${row.row ?? ''}:${row.ref ?? ''}:${row.status ?? ''}`;
}
