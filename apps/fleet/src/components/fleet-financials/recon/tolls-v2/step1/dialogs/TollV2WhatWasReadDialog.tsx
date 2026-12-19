import React, { useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import { btn, headingFont } from '../../../reconLook';
import { cn } from '../../../../../ui/utils';
import type { TollV2ImportReport, TollV2ImportReportRow } from '../tollV2ImportTypes';
import { fmtTollMinor, formatTimeJm } from '../../tollV2Format';
import { importRowStatusLabel, isImportProblemRow } from '../tollV2ImportReportFormat';

type Filter = 'all' | 'new' | 'already' | 'problems';

function rowMatchesFilter(row: TollV2ImportReportRow, filter: Filter): boolean {
  const s = String(row.status ?? '');
  if (filter === 'all') return true;
  if (filter === 'new') return s === 'new';
  if (filter === 'already') return s === 'unchanged' || s === 'trip_only';
  return isImportProblemRow(row);
}

export function TollV2WhatWasReadDialog({
  open,
  onOpenChange,
  report,
  onFixDriver,
  onWhichCar,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  report: TollV2ImportReport | null;
  onFixDriver: (row: TollV2ImportReportRow) => void;
  onWhichCar: (row: TollV2ImportReportRow) => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [visible, setVisible] = useState(50);

  const rows = report?.report ?? [];
  const counts = useMemo(
    () => ({
      all: rows.length,
      new: rows.filter((r) => r.status === 'new').length,
      already: rows.filter((r) => r.status === 'unchanged' || r.status === 'trip_only').length,
      problems: rows.filter(isImportProblemRow).length,
    }),
    [rows],
  );

  const filtered = useMemo(() => rows.filter((r) => rowMatchesFilter(r, filter)), [rows, filter]);
  const slice = filtered.slice(0, visible);

  const title = report?.fileName
    ? `What was read · ${report.fileName}`
    : 'What was read';

  const fixButtons = (row: TollV2ImportReportRow) => {
    const reason = String(row.reason ?? row.status ?? '');
    const isDriver = reason.includes('driver') || row.status === 'unknown_driver';
    const isPlate = reason.includes('plate') || reason.includes('vehicle') || row.status === 'unknown_plate';
    return (
      <>
        {isDriver ? (
          <button type="button" className={btn.secondary} onClick={() => onFixDriver(row)}>
            Fix driver
          </button>
        ) : null}
        {isPlate ? (
          <button type="button" className={btn.secondary} onClick={() => onWhichCar(row)}>
            Which car?
          </button>
        ) : null}
      </>
    );
  };
  const statusTone = (row: TollV2ImportReportRow) =>
    isImportProblemRow(row)
      ? 'bg-[#ffe4e6] text-[#be123c]'
      : row.status === 'new'
        ? 'bg-[#d1fae5] text-[#047857]'
        : 'bg-[#f1f5f9] text-[#334155]';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] gap-0 overflow-y-auto rounded-[28px] border-0 bg-white p-5 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] sm:max-w-3xl md:p-7 dark:bg-slate-900 [&>button.absolute]:flex [&>button.absolute]:h-11 [&>button.absolute]:w-11 [&>button.absolute]:items-center [&>button.absolute]:justify-center [&>button.absolute]:rounded-full">
        <DialogHeader className="pr-10 text-left">
          <DialogTitle className="text-[20px] font-bold leading-7 text-[#0b1026] dark:text-slate-50" style={headingFont}>
            {title}
          </DialogTitle>
          {report?.at ? (
            <p className="text-[14px] text-[#475569] dark:text-slate-400">
              Read {new Date(report.at).toLocaleString('en-JM', { timeZone: 'America/Jamaica' })}
            </p>
          ) : null}
        </DialogHeader>
        <div className="mt-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {(
            [
              ['all', 'All'],
              ['new', 'New'],
              ['already', 'Already in'],
              ['problems', 'Problems'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => {
                setFilter(key);
                setVisible(50);
              }}
              className={cn(
                'inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-full px-4 text-[14px] font-semibold transition',
                filter === key
                  ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white'
                  : 'border-[1.5px] border-[#e2e8f0] bg-white text-[#334155] hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
              )}
            >
              {label} ({counts[key]})
            </button>
          ))}
        </div>
        {slice.length === 0 ? (
          <p className="mt-4 rounded-2xl bg-[#f8f9fe] px-4 py-8 text-center text-[14px] text-[#475569] dark:bg-slate-800/60 dark:text-slate-400">
            No rows here
          </p>
        ) : (
          <>
            <ul className="mt-4 space-y-2 md:hidden">
              {slice.map((row, i) => (
                <li key={`${row.row ?? i}`} className="rounded-2xl border border-[#e9ecf5] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{String(row.ref ?? '—')}</p>
                      <p className="text-[13px] text-[#475569] dark:text-slate-400">
                        Row {row.row ?? i + 1} · {formatTimeJm(String(row.occurred_at ?? ''))}
                      </p>
                    </div>
                    <span className="text-[15px] font-semibold tabular-nums text-[#0b1026] dark:text-slate-100">
                      {typeof row.amount_minor === 'number' ? fmtTollMinor(row.amount_minor) : '—'}
                    </span>
                  </div>
                  <span className={cn('mt-2 inline-flex rounded-full px-2.5 py-0.5 text-[13px] font-semibold', statusTone(row))}>
                    {importRowStatusLabel(row)}
                  </span>
                  <div className="mt-3 flex flex-col gap-2 empty:hidden">{fixButtons(row)}</div>
                </li>
              ))}
            </ul>
            <div className="mt-4 hidden overflow-x-auto rounded-2xl border border-[#e9ecf5] md:block dark:border-slate-800">
              <table className="w-full text-left text-[14px]">
                <thead className="bg-[#f8f9fe] text-[13px] font-semibold text-[#475569] dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Row</th>
                    <th className="px-4 py-3">What</th>
                    <th className="px-4 py-3">When</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {slice.map((row, i) => (
                    <tr key={`${row.row ?? i}`} className="border-t border-[#e9ecf5] dark:border-slate-800">
                      <td className="px-4 py-3 tabular-nums">{row.row ?? i + 1}</td>
                      <td className="px-4 py-3">{String(row.ref ?? '—')}</td>
                      <td className="px-4 py-3">{formatTimeJm(String(row.occurred_at ?? ''))}</td>
                      <td className="px-4 py-3 tabular-nums">
                        {typeof row.amount_minor === 'number' ? fmtTollMinor(row.amount_minor) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-[13px] font-semibold', statusTone(row))}>
                          {importRowStatusLabel(row)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">{fixButtons(row)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <p className="mt-3 text-[13px] text-[#475569] dark:text-slate-400">
          Showing {Math.min(visible, filtered.length)} of {filtered.length} rows
        </p>
        <DialogFooter className="mt-5 flex-col-reverse gap-2 sm:flex-row sm:gap-2">
          {visible < filtered.length ? (
            <button type="button" className={btn.secondary} onClick={() => setVisible((v) => v + 50)}>
              Show more
            </button>
          ) : null}
          <button type="button" className={btn.secondary} onClick={() => onOpenChange(false)}>
            Close
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
