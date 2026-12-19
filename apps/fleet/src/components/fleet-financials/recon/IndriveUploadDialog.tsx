/**
 * Inline InDrive trip upload for Week Reconciliation sources (R2-24).
 * Inline panel (not Radix Dialog) so Windows file picker is not swallowed.
 */
import React, { useId, useState } from 'react';
import { CheckCircle2, Loader2, UploadCloud, FileText, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../../ui/utils';
import { btn, headingFont } from './reconLook';
import {
  commitIndriveImport,
  previewIndriveImport,
  type CommitIndrivePreview,
} from '../../../utils/commitIndriveImport';

export function IndriveUploadDialog({
  open,
  onOpenChange,
  weekLabel,
  weekKey,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  weekLabel: string;
  weekKey: string;
  onImported: () => void | Promise<void>;
}) {
  const inputId = useId();
  const [fileName, setFileName] = useState('');
  const [csvText, setCsvText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<CommitIndrivePreview | null>(null);
  const [progress, setProgress] = useState(0);

  const reset = () => {
    setFileName('');
    setCsvText('');
    setParsing(false);
    setPreviewBusy(false);
    setBusy(false);
    setDragOver(false);
    setPreview(null);
    setProgress(0);
  };

  const close = () => {
    if (busy) return;
    reset();
    onOpenChange(false);
  };

  const ingestFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      toast.error('CSV only');
      return;
    }
    setParsing(true);
    setPreview(null);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      setFileName(file.name);
      setCsvText(text);
      setParsing(false);
      if (!text.trim()) toast.error('File is empty');
    };
    reader.onerror = () => {
      setParsing(false);
      toast.error(`Failed to read ${file.name}`);
    };
    reader.readAsText(file);
  };

  const runPreview = async () => {
    if (!csvText.trim()) {
      toast.error('Choose an InDrive CSV first');
      return;
    }
    setPreviewBusy(true);
    try {
      const p = await previewIndriveImport(csvText, weekKey);
      setPreview(p);
      if (p.inWeekCount === 0) {
        toast.error(
          p.platformMatchCount === 0
            ? 'No InDrive trips in this file'
            : 'No InDrive trips fall inside this week',
        );
      }
    } catch (e) {
      setPreview(null);
      toast.error(e instanceof Error ? e.message : 'Preview failed');
    } finally {
      setPreviewBusy(false);
    }
  };

  const runImport = async () => {
    if (!csvText.trim()) {
      toast.error('Choose an InDrive CSV first');
      return;
    }
    setBusy(true);
    setProgress(0);
    try {
      if (!preview) {
        const p = await previewIndriveImport(csvText, weekKey);
        setPreview(p);
      }
      const result = await commitIndriveImport(csvText, weekKey, setProgress);
      toast.success(
        `InDrive import saved · ${result.successCount.toLocaleString()} trip(s) in week`,
      );
      reset();
      onOpenChange(false);
      await onImported();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'InDrive import failed');
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const pickBlocked = parsing || busy || previewBusy;

  const tile = (label: string, value: number, accent = false) => (
    <div className="rounded-2xl bg-[#f5f6fe] px-4 py-3 dark:bg-slate-800/60">
      <p className="text-[13px] text-[#475569] dark:text-slate-400">{label}</p>
      <p style={headingFont} className={cn('mt-1 text-[24px] font-extrabold tabular-nums', accent ? 'text-[#4f46e5] dark:text-indigo-300' : 'text-[#0b1026] dark:text-slate-50')}>
        {value.toLocaleString('en-US')}
      </p>
    </div>
  );

  return (
    <div
      className="rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:p-7 dark:border-slate-800 dark:bg-slate-900"
      data-testid="recon-indrive-upload"
    >
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <p className='text-[22px] font-bold leading-7 text-[#0b1026] dark:text-slate-50' style={headingFont}>InDrive trip upload</p>
          <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-400">
            Week of {weekLabel}. Only InDrive trips inside this week are added.
          </p>
        </div>
        <button
          type="button"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe] dark:text-slate-300 dark:hover:bg-slate-800"
          disabled={busy}
          aria-label="Close InDrive upload"
          onClick={close}
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {fileName ? (
        <div className="flex items-center gap-3 rounded-2xl border border-[#e2e8f0] bg-[#f8f9fe] px-4 py-3 dark:border-slate-700 dark:bg-slate-800/60">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#e0e7ff] text-[#4f46e5]" aria-hidden>
            <FileText className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{fileName}</p>
            <p className="text-[13px] text-[#475569] dark:text-slate-400">InDrive trip export · CSV</p>
          </div>
          <button
            type="button"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-white dark:text-slate-300 dark:hover:bg-slate-900"
            disabled={busy}
            aria-label={`Remove ${fileName}`}
            onClick={() => {
              setFileName('');
              setCsvText('');
              setPreview(null);
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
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
            ingestFile(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            'relative flex flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed px-4 py-10 text-center transition-colors',
            dragOver
              ? 'border-[#4f46e5] bg-[#eef2ff] dark:bg-indigo-950/40'
              : 'border-[#c7cde0] bg-[#fafbff] hover:border-[#4f46e5] dark:border-slate-700 dark:bg-slate-900/60',
            pickBlocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
          )}
        >
          <input
            id={inputId}
            type="file"
            accept=".csv,text/csv"
            disabled={pickBlocked}
            className={cn('absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0', pickBlocked && 'pointer-events-none')}
            onChange={(e) => {
              ingestFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <div className="pointer-events-none flex flex-col items-center">
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]" aria-hidden>
              {parsing ? <Loader2 className="h-6 w-6 animate-spin" /> : <UploadCloud className="h-6 w-6" />}
            </span>
            <p className='text-[16px] font-bold text-[#0b1026] dark:text-slate-100' style={headingFont}>
              {parsing ? 'Reading file…' : 'Choose the InDrive trip export'}
            </p>
            <p className="mt-1 text-[13px] text-[#475569] dark:text-slate-400">One CSV file · Monday to Sunday · or drop it here</p>
            <span className={cn(btn.secondary, 'mt-4')}>Choose file</span>
          </div>
        </label>
      )}

      {preview ? (
        <div className="mt-4 rounded-2xl border border-[#e9ecf5] p-4 dark:border-slate-800">
          <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Impact preview</p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {tile('Rows parsed', preview.totalParsed)}
            {tile('InDrive matches', preview.platformMatchCount)}
            {tile('In-week trips', preview.inWeekCount, true)}
          </div>
          {preview.outsideWeekCount > 0 ? (
            <p className="mt-3 text-[13px] text-[#475569] dark:text-slate-400">{preview.outsideWeekCount} outside week (excluded)</p>
          ) : null}
          {preview.errors.length > 0 ? (
            <p className="mt-2 text-[13px] font-semibold text-[#b45309]">{preview.errors.length} validation issue(s)</p>
          ) : null}
        </div>
      ) : null}

      {preview && preview.inWeekCount > 0 ? (
        <p className="mt-4 flex items-start gap-2 rounded-2xl border border-[#a7f3d0] bg-[#ecfdf5] px-4 py-3 text-[14px] text-[#047857] dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          Only the {preview.inWeekCount.toLocaleString('en-US')} in-week InDrive trips will be added.
        </p>
      ) : null}

      {busy ? <p className="mt-3 text-[14px] text-[#475569] dark:text-slate-400">Saving… {progress}%</p> : null}

      <div className="mt-5 flex flex-col-reverse gap-2 border-t border-[#e9ecf5] pt-5 sm:flex-row sm:justify-end dark:border-slate-800">
        <button type="button" className={btn.secondary} disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className={btn.secondary}
          disabled={busy || previewBusy || parsing || !csvText.trim()}
          onClick={() => void runPreview()}
        >
          {previewBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Preview impact
        </button>
        <button
          type="button"
          className={btn.primary}
          disabled={busy || parsing || !csvText.trim()}
          onClick={() => void runImport()}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {busy ? 'Saving…' : 'Save InDrive trips'}
        </button>
      </div>
    </div>
  );
}
