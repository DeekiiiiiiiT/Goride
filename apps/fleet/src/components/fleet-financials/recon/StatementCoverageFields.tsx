import { coverageGapMessage, coverageWideWarning, formatCoverDay } from '@roam/finance-core';

type CoverageInput = {
  coverageStart: string;
  coverageEnd: string;
  savedStart?: string | null;
  savedEnd?: string | null;
  weekKey?: string | null;
  filePeriodStart?: string | null;
  filePeriodEnd?: string | null;
  allowWide?: boolean;
  sourceLabel?: string | null;
};

type Props = CoverageInput & {
  dataStart?: string | null;
  dataEnd?: string | null;
  onCoverageStart: (value: string) => void;
  onCoverageEnd: (value: string) => void;
};

export function statementCoverageError(input: CoverageInput): string | null {
  return coverageGapMessage({
    coverageStart: input.coverageStart || null,
    coverageEnd: input.coverageEnd || null,
    dataStart: input.savedStart || null,
    dataEnd: input.savedEnd || null,
    weekKey: input.weekKey,
    filePeriodStart: input.filePeriodStart,
    filePeriodEnd: input.filePeriodEnd,
    allowWide: input.allowWide,
  });
}

export function statementCoverageWarning(input: CoverageInput): string | null {
  if (!input.allowWide) return null;
  if (statementCoverageError({ ...input, allowWide: false })) {
    return coverageWideWarning({
      coverageStart: input.coverageStart || null,
      coverageEnd: input.coverageEnd || null,
      dataStart: input.savedStart || null,
      dataEnd: input.savedEnd || null,
      sourceLabel: input.sourceLabel,
    });
  }
  return null;
}

/** Editable “this file covers” range. Empty days inside it count as no activity. */
export function StatementCoverageFields({
  coverageStart,
  coverageEnd,
  dataStart,
  dataEnd,
  savedStart,
  savedEnd,
  weekKey,
  filePeriodStart,
  filePeriodEnd,
  allowWide,
  sourceLabel,
  onCoverageStart,
  onCoverageEnd,
}: Props) {
  const coverageInput = {
    coverageStart,
    coverageEnd,
    savedStart,
    savedEnd,
    weekKey,
    filePeriodStart,
    filePeriodEnd,
    allowWide,
    sourceLabel,
  };
  const error = statementCoverageError(coverageInput);
  const warning = statementCoverageWarning(coverageInput);
  const coverLabel =
    coverageStart && coverageEnd
      ? `${formatCoverDay(coverageStart)} – ${formatCoverDay(coverageEnd)}`
      : '';
  const txLabel =
    dataStart && dataEnd
      ? `${formatCoverDay(dataStart)} to ${formatCoverDay(dataEnd)}`
      : '';

  const field =
    'mt-1.5 h-12 w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-3 text-[15px] text-[#0b1026] outline-none focus:border-[#4f46e5] focus:ring-4 focus:ring-[#4f46e5]/15 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

  return (
    <div className="space-y-3">
      <div className="space-y-3 rounded-2xl border border-[#e2e8f0] bg-[#f8f9fe] px-4 py-4 dark:border-slate-700 dark:bg-slate-800/60">
        <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
          This file covers{coverLabel ? ` ${coverLabel}` : ''}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-[13px] text-[#475569] dark:text-slate-400">
            From
            <input
              type="date"
              value={coverageStart}
              onChange={(e) => onCoverageStart(e.target.value)}
              className={field}
            />
          </label>
          <label className="block text-[13px] text-[#475569] dark:text-slate-400">
            To
            <input
              type="date"
              value={coverageEnd}
              onChange={(e) => onCoverageEnd(e.target.value)}
              className={field}
            />
          </label>
        </div>
        {txLabel ? (
          <p className="text-[13px] text-[#475569] dark:text-slate-400">Transactions run from {txLabel}.</p>
        ) : null}
        {error ? <p className="text-[13px] font-semibold text-[#be123c]">{error}</p> : null}
        {!error && warning ? <p className="text-[13px] font-semibold text-[#b45309]">{warning}</p> : null}
      </div>
      <p className="text-[13px] text-[#4f46e5] dark:text-indigo-300">
        Days in this range with no transactions count as no activity.
      </p>
    </div>
  );
}
