/**
 * In-place Uber cash refresh on Close Week (no navigate to Imports).
 * Inline panel (not Radix Dialog) so Windows file picker is not swallowed.
 * Preview → commit; no auto week sync. Optional Rebuild is separate.
 */
import React, { useCallback, useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Papa from 'papaparse';
import { Loader2, UploadCloud, FileText, X, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { readUberTollsIntoNewSystem } from '../../utils/readUberTollsIntoNewSystem';
import { TOLL_V2_WEEKS_KEY } from './recon/tolls-v2/useTollV2Weeks';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';
import {
  detectFileType,
  validateFile,
  extractReportDate,
  type FileData,
} from '../../utils/csvHelpers';
import {
  commitUberCashRefresh,
  isUberImportFileType,
  movedForwardMessage,
  previewUberCashRefresh,
  type UberCashRefreshPreview,
} from '../../utils/commitUberImportFromFiles';
import { api, fetchFleetTimezone } from '../../services/api';
import { importUberTimelinesForWeek, type TimelineWeekImportLine } from '../../utils/importUberTimelinesForWeek';

function fileTypeLabel(type: FileData['type']): string {
  switch (type) {
    case 'uber_payment_driver':
      return 'Driver payments (statement cash)';
    case 'uber_payment':
      return 'Payment lines (trip cash)';
    case 'uber_trip':
      return 'Trip activity';
    case 'uber_payment_org':
      return 'Org payments';
    case 'uber_activity_timeline':
      return 'Activity timeline';
    default:
      return type.replace(/^uber_/, '').replace(/_/g, ' ');
  }
}

const MONEY = (n: number) =>
  '$' +
  Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Reads the picked CSVs and keeps only Uber exports (reports + activity timelines). */
export async function parseUberCsvFiles(acceptedFiles: File[]): Promise<FileData[]> {
  const next: FileData[] = [];
  for (const file of acceptedFiles) {
    if (!file.name.toLowerCase().endsWith('.csv')) {
      toast.error(`${file.name}: CSV only`);
      continue;
    }
    try {
      const text = await file.text();
      const firstLine = text.split(/\r?\n/).find((l) => l.trim()) || '';
      const results = await new Promise<Papa.ParseResult<Record<string, unknown>> | null>((resolve) => {
        Papa.parse<Record<string, unknown>>(text, {
          header: true,
          skipEmptyLines: true,
          complete: (r) => resolve(r),
          error: () => resolve(null),
        });
      });
      if (!results) {
        toast.error(`Failed to parse ${file.name}`);
        continue;
      }
      const fields = results.meta.fields ?? [];
      const type = detectFileType(fields, file.name, firstLine);
      if (!isUberImportFileType(type) && type !== 'uber_activity_timeline') {
        toast.message(`${file.name}: skipped (not an Uber export)`);
        continue;
      }
      const fileData: FileData & { rawFile?: File; rawText?: string } = {
        id: Math.random().toString(36).slice(2, 11),
        name: file.name,
        rows: results.data as FileData['rows'],
        headers: fields,
        type,
        rawFile: file,
      };
      if (type === 'uber_activity_timeline') fileData.rawText = text;
      fileData.validationErrors = validateFile(fileData);
      fileData.reportDate = extractReportDate(fileData);
      next.push(fileData);
    } catch {
      toast.error(`Failed to read ${file.name}`);
    }
  }
  if (acceptedFiles.length > 0 && next.length === 0) {
    toast.error('No Uber CSVs recognized — use payments_driver / payments_transaction / trip_activity.');
  }
  return next;
}

/**
 * Saves one week's Uber files: cash refresh, then tolls (new toll system), then activity timelines.
 * Throws when the cash refresh fails; timeline problems come back in timelineLines instead.
 */
export async function saveUberFilesForWeek(
  files: FileData[],
  weekKey: string,
  opts: {
    onUberFilesForToll?: (files: { paymentsTransaction?: File; tripActivity?: File }) => void | Promise<void>;
    /** Called after the plain toll read (when onUberFilesForToll is not given). */
    onTollsRead?: () => void;
  } = {},
): Promise<{ timelineLines: TimelineWeekImportLine[]; timelineFailed: boolean }> {
  // Activity timelines go to their own import; the cash / toll steps only see the Uber reports.
  const timelineFiles = files.filter((f) => f.type === 'uber_activity_timeline') as Array<
    FileData & { rawText?: string }
  >;
  const uberFiles = files.filter((f) => f.type !== 'uber_activity_timeline');
  const paymentFile = uberFiles.find((f) => f.type === 'uber_payment' && 'rawFile' in f);
  const tripFile = uberFiles.find((f) => f.type === 'uber_trip' && 'rawFile' in f);
  const tollFiles = {
    paymentsTransaction:
      paymentFile && 'rawFile' in paymentFile ? (paymentFile as { rawFile?: File }).rawFile : undefined,
    tripActivity: tripFile && 'rawFile' in tripFile ? (tripFile as { rawFile?: File }).rawFile : undefined,
  };
  if (uberFiles.length > 0) {
    try {
      const result = await commitUberCashRefresh(uberFiles, weekKey, { closeWeekMode: true });
      toast.success(
        `Cash refresh saved · ${result.tripCount} trip(s) · statement ${MONEY(result.statementCashTotal)}`,
      );
      // Late rows go forward: Uber money dated in a closed week was added to an open week instead.
      for (const m of result.movedForward ?? []) {
        toast.info(movedForwardMessage(m), { duration: 15000 });
      }
    } catch (e) {
      // P3-R4: the same files again (e.g. after "Fix driver" / "Which car?"). Cash is not posted twice, but the
      // toll import still runs: it changes nothing on a repeat and reads the rows that were just fixed.
      if ((e as { code?: string })?.code !== 'DUPLICATE_FILE_HASH') throw e;
      toast.info('These Uber files were already imported, so cash was not posted again. Reading their tolls again.');
    }
    // Every Uber upload also goes to the new toll system (paybacks and take-backs). Week Reconciliation step 1
    // passes its own handler (it shows the read on its card); every other place uses the plain toll upload.
    if (opts.onUberFilesForToll) {
      await opts.onUberFilesForToll(tollFiles);
    } else {
      await readUberTollsIntoNewSystem(tollFiles);
      // The read tolls change the weeks list (Toll Health, take-backs) on every screen using this dialog.
      opts.onTollsRead?.();
    }
  }
  let timelineLines: TimelineWeekImportLine[] = [];
  if (timelineFiles.length > 0) {
    try {
      const rosterRes = await api.getDriversRoster();
      const roster = (rosterRes?.data || []) as Array<{ id: string; name: string; uberDriverId?: string }>;
      const tz = await fetchFleetTimezone();
      timelineLines = await importUberTimelinesForWeek(timelineFiles, roster, tz, (driverId, body) =>
        api.importUberActivityTimeline(driverId, body),
      );
    } catch (e) {
      timelineLines = timelineFiles.map((f) => ({
        fileName: f.name,
        ok: false,
        message: `${f.name}: ${e instanceof Error ? e.message : 'Activity timeline import failed'}`,
      }));
    }
    for (const line of timelineLines) if (line.ok) toast.success(line.message);
  }
  return { timelineLines, timelineFailed: timelineLines.some((l) => !l.ok) };
}

export function CloseWeekUberReimportDialog({
  open,
  onOpenChange,
  weekLabel,
  weekKey,
  onImported,
  onUberFilesForToll,
  onRebuildWeek,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  weekLabel: string;
  weekKey: string;
  onImported: () => void | Promise<void>;
  /** After earnings import succeeds — same CSVs for toll v2 `uber` import. */
  onUberFilesForToll?: (files: {
    paymentsTransaction?: File;
    tripActivity?: File;
  }) => void | Promise<void>;
  /** Explicit reseal + rebuild — warn user Collect/Pay may reopen. */
  onRebuildWeek?: () => void | Promise<void>;
}) {
  const queryClient = useQueryClient();
  const inputId = useId();
  const [files, setFiles] = useState<FileData[]>([]);
  const [parsing, setParsing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [rebuildBusy, setRebuildBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<UberCashRefreshPreview | null>(null);
  const [timelineLines, setTimelineLines] = useState<TimelineWeekImportLine[]>([]);

  const reset = () => {
    setFiles([]);
    setParsing(false);
    setBusy(false);
    setPreviewBusy(false);
    setRebuildBusy(false);
    setDragOver(false);
    setPreview(null);
    setTimelineLines([]);
  };

  const close = () => {
    if (busy || rebuildBusy) return;
    reset();
    onOpenChange(false);
  };

  const ingestFiles = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0) return;
    setParsing(true);
    setPreview(null);
    void parseUberCsvFiles(acceptedFiles).then((next) => {
      setFiles((prev) => [...prev, ...next]);
      setParsing(false);
    });
  }, []);

  const runPreview = async () => {
    if (files.length === 0) {
      toast.error('Choose Uber CSVs first');
      return;
    }
    setPreviewBusy(true);
    try {
      const p = await previewUberCashRefresh(files.filter((f) => f.type !== 'uber_activity_timeline'), weekKey);
      setPreview(p);
    } catch (e) {
      setPreview(null);
      toast.error(e instanceof Error ? e.message : 'Preview failed');
    } finally {
      setPreviewBusy(false);
    }
  };

  const runImport = async () => {
    if (files.length === 0) {
      toast.error('Choose at least one Uber CSV first');
      return;
    }
    setBusy(true);
    setTimelineLines([]);
    try {
      const uberFiles = files.filter((f) => f.type !== 'uber_activity_timeline');
      if (uberFiles.length > 0 && !preview) {
        setPreview(await previewUberCashRefresh(uberFiles, weekKey));
      }
      const { timelineLines: lines, timelineFailed } = await saveUberFilesForWeek(files, weekKey, {
        onUberFilesForToll,
        onTollsRead: () => void queryClient.invalidateQueries({ queryKey: TOLL_V2_WEEKS_KEY }),
      });
      setTimelineLines(lines);
      // A timeline problem never undoes or blocks the Uber reports. When one fails, the panel stays
      // open so its message (add the ID columns / save the Uber ID on the Profile) can be read.
      if (!timelineFailed) onOpenChange(false);
      await onImported();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Uber cash refresh failed');
    } finally {
      setBusy(false);
    }
  };

  const runRebuild = async () => {
    if (!onRebuildWeek) return;
    const ok = window.confirm(
      'Rebuild week books will reseal Tolls/Fuel/Earnings and recalculate Collect/Pay. Cash desk may reopen. Continue?',
    );
    if (!ok) return;
    setRebuildBusy(true);
    try {
      await onRebuildWeek();
      toast.success('Week books rebuilt');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Rebuild failed');
    } finally {
      setRebuildBusy(false);
    }
  };

  if (!open) return null;

  const pickBlocked = parsing || busy || previewBusy;

  return (
    <div
      className="mt-3 rounded-lg border border-indigo-200 bg-white p-4 shadow-sm"
      data-testid="close-week-uber-reimport"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">Uber cash refresh</p>
          <p className="mt-1 text-xs text-slate-600">
            Week of {weekLabel}. Requires{' '}
            <span className="font-medium text-slate-800">payments_driver</span> and{' '}
            <span className="font-medium text-slate-800">payments_transaction</span> (or trip
            activity). Toll Recon markings are kept. Does not auto-rebuild Collect/Pay.
          </p>
        </div>
        <button
          type="button"
          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          disabled={busy || rebuildBusy}
          aria-label="Close re-import"
          onClick={close}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <label
        htmlFor={inputId}
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!pickBlocked) setDragOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!pickBlocked) setDragOver(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragOver(false);
          if (pickBlocked) return;
          ingestFiles(Array.from(e.dataTransfer.files || []));
        }}
        className={cn(
          'relative flex flex-col items-center justify-center overflow-hidden rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors',
          dragOver
            ? 'border-indigo-500 bg-indigo-50'
            : 'border-indigo-300 bg-white hover:border-indigo-500 hover:bg-indigo-50/60',
          pickBlocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
        )}
      >
        <input
          id={inputId}
          type="file"
          accept=".csv,text/csv"
          multiple
          disabled={pickBlocked}
          className={cn(
            'absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0',
            pickBlocked && 'pointer-events-none',
          )}
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            ingestFiles(list);
            e.target.value = '';
          }}
        />
        <div className="pointer-events-none flex flex-col items-center">
          {parsing ? (
            <Loader2 className="mb-2 h-8 w-8 animate-spin text-indigo-600" />
          ) : (
            <UploadCloud className="mb-2 h-8 w-8 text-indigo-600" />
          )}
          <p className="text-sm font-medium text-slate-900">
            {parsing ? 'Reading files…' : 'Drop Uber CSVs here or click to browse'}
          </p>
          <p className="mt-1 text-xs text-slate-500">Multiple files OK · .csv only</p>
          <p className="mt-1 text-xs text-slate-500" data-testid="uber-upload-timeline-hint">
            Add each driver's activity timeline here too — with the reports or on its own.
          </p>
          <span className="mt-4 inline-flex h-10 items-center rounded-md border border-indigo-300 bg-white px-4 text-sm font-medium text-slate-900 shadow-sm">
            Browse files…
          </span>
        </div>
      </label>

      {files.length > 0 ? (
        <ul className="mt-3 max-h-40 space-y-1.5 overflow-y-auto rounded-md border border-slate-200 bg-white p-2 text-xs">
          {files.map((f) => (
            <li
              key={f.id}
              className="flex items-center justify-between gap-2 rounded px-2 py-1.5 hover:bg-slate-50"
            >
              <span className="flex min-w-0 items-center gap-2">
                <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate font-medium text-slate-800">{f.name}</span>
                <span className="shrink-0 text-slate-500">{fileTypeLabel(f.type)}</span>
              </span>
              <button
                type="button"
                className="relative z-20 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                disabled={busy}
                aria-label={`Remove ${f.name}`}
                onClick={() => {
                  setPreview(null);
                  setFiles((prev) => prev.filter((x) => x.id !== f.id));
                }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {timelineLines.length > 0 ? (
        <div className="mt-3 rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-950">
          <p className="font-medium text-violet-900">Activity timelines</p>
          <ul className="mt-1 space-y-0.5">
            {timelineLines.map((line) => (
              <li key={line.fileName}>{line.message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {preview ? (
        <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <p className="font-medium text-slate-900">Impact preview</p>
          <ul className="mt-1 space-y-0.5">
            <li>
              In-week trips: {preview.tripCountInWeek}
              {preview.tripCountOutsideWeek > 0
                ? ` · ${preview.tripCountOutsideWeek} outside week (excluded)`
                : ''}
            </li>
            <li>Payment lines (in week): {preview.paymentLineCount}</li>
            <li>
              Statement cash {MONEY(preview.statementCashTotal)} vs trip cash{' '}
              {MONEY(preview.tripCashTotal)} (Δ {MONEY(preview.cashDelta)})
            </li>
            <li>
              {preview.existingCashWashCount > 0
                ? `${preview.existingCashWashCount} trip(s) already cash-washed — markings will be kept`
                : 'Toll Recon markings on matching trips will be kept'}
            </li>
          </ul>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy || rebuildBusy} onClick={close}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || previewBusy || parsing || files.length === 0}
          onClick={() => void runPreview()}
        >
          {previewBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Preview impact
        </Button>
        <Button
          type="button"
          className="bg-indigo-700 hover:bg-indigo-800"
          disabled={busy || parsing || files.length === 0}
          onClick={() => void runImport()}
        >
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {busy ? 'Saving…' : 'Save cash refresh'}
        </Button>
      </div>

      {onRebuildWeek ? (
        <div className="mt-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div className="flex-1">
            <p className="font-medium">Advanced: rebuild week books</p>
            <p className="mt-0.5 text-amber-900/90">
              Reseals lanes and recalculates Collect/Pay. Only after cash refresh if books still look
              wrong.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2 h-8 border-amber-300 bg-white"
              disabled={rebuildBusy || busy}
              onClick={() => void runRebuild()}
            >
              {rebuildBusy ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
              Rebuild week books
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
