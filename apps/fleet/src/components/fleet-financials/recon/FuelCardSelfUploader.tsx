import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { FileText, Loader2, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { usePermissions } from '../../../hooks/usePermissions';
import { cn } from '../../ui/utils';
import { btn, headingFont, SettlePopup } from './reconLook';
import {
  createReconImport,
  isReconUnavailable,
  parseReconImport,
  ReconApiError,
  type ReconImportPreview,
} from '../../../services/reconApi';
import { fuelService } from '../../../services/fuelService';
import type { FuelCard, JaaProgram } from '../../../types/fuel';
import type { FileData } from '../../../utils/csvHelpers';
import {
  buildFuelEntriesFromFiles,
  commitFuelStatementImport,
  fuelDateBounds,
  parseFuelStatementFile,
  selfServeCompanyCodesFromPrograms,
} from '../../../utils/fuelStatementImportFlow';
import type { FuelReconSourceId } from '../../../utils/registerFuelCardWithRecon';
import type { FuelEntry } from '../../../types/fuel';
import { defaultDeclaredCoverage } from '@roam/finance-core';
import {
  StatementCoverageFields,
  statementCoverageError,
} from './StatementCoverageFields';

type Props = {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  weekKey: string;
  sourceId: FuelReconSourceId;
};

export function FuelCardSelfUploader({ isOpen, onClose, onSuccess, weekKey, sourceId }: Props) {
  const { can } = usePermissions();
  const allowWide = can('recon.approve');
  const [busy, setBusy] = useState(false);
  const [fileData, setFileData] = useState<FileData | null>(null);
  const [entries, setEntries] = useState<FuelEntry[]>([]);
  const [preview, setPreview] = useState<ReconImportPreview | null>(null);
  const [coverageStart, setCoverageStart] = useState('');
  const [coverageEnd, setCoverageEnd] = useState('');
  const [importId, setImportId] = useState<string | null>(null);
  const [fuelCards, setFuelCards] = useState<FuelCard[]>([]);
  const [jaaPrograms, setJaaPrograms] = useState<JaaProgram[]>([]);

  const selfServeCodes = useMemo(() => selfServeCompanyCodesFromPrograms(jaaPrograms), [jaaPrograms]);
  const jaaImportOptions = useMemo(
    () =>
      selfServeCodes.size > 0
        ? { allowedCompanyCodes: selfServeCodes, requireCardMatch: true as const }
        : undefined,
    [selfServeCodes],
  );

  useEffect(() => {
    if (!isOpen) return;
    void (async () => {
      try {
        const [cards, programs] = await Promise.all([
          fuelService.getFuelCards(),
          fuelService.getJaaPrograms().catch(() => [] as JaaProgram[]),
        ]);
        setFuelCards(cards);
        setJaaPrograms(programs);
      } catch {
        toast.warning('Could not load fuel cards — matching may be incomplete.');
      }
    })();
  }, [isOpen]);

  const reset = () => {
    setFileData(null);
    setEntries([]);
    setPreview(null);
    setCoverageStart('');
    setCoverageEnd('');
    setImportId(null);
    setBusy(false);
  };

  useEffect(() => {
    if (!preview?.coverage_start || !preview?.coverage_end) return;
    setCoverageStart(preview.coverage_start);
    setCoverageEnd(preview.coverage_end);
  }, [preview]);

  const handleClose = () => {
    reset();
    onClose();
  };

  const processFile = useCallback(
    async (file: File) => {
      setBusy(true);
      try {
        const parsed = await parseFuelStatementFile(file);
        if (parsed.type !== 'fuel_statement') {
          toast.error('Upload a JAA StatementDetails or fuel statement CSV.');
          return;
        }
        if (sourceId === 'fuel_card_self' && selfServeCodes.size === 0) {
          toast.error('Self-serve JAA is not configured for this fleet.');
          return;
        }
        const fuelEntries = await buildFuelEntriesFromFiles([parsed], fuelCards, jaaImportOptions);
        if (fuelEntries.length === 0) {
          toast.warning('No fuel fill rows found in this file.');
          return;
        }
        setFileData(parsed);
        setEntries(fuelEntries);
        const prefill = defaultDeclaredCoverage({
          weekKey,
          dataStart: fuelDateBounds(fuelEntries).min,
          dataEnd: fuelDateBounds(fuelEntries).max,
        });
        setCoverageStart(prefill.coverageStart || '');
        setCoverageEnd(prefill.coverageEnd || '');

        const { importId: stagedId } = await createReconImport({
          sourceId,
          weekKey: weekKey.slice(0, 10),
          fileName: file.name,
        });
        setImportId(stagedId);

        try {
          const csvText = file.name.toLowerCase().endsWith('.csv') ? await file.text() : '';
          const { preview: serverPreview } = await parseReconImport(stagedId, {
            mode: 'fuel',
            weekKey: weekKey.slice(0, 10),
            csvText: csvText || undefined,
            rows: fuelEntries as unknown as Record<string, unknown>[],
          });
          setPreview(serverPreview);
        } catch (e) {
          if (!isReconUnavailable(e)) {
            console.warn('[Fuel recon] parse staging failed', e);
          }
          const bounds = fuelDateBounds(fuelEntries);
          const declared = defaultDeclaredCoverage({
            weekKey,
            dataStart: bounds.min,
            dataEnd: bounds.max,
          });
          setPreview({
            new: fuelEntries.map((_, i) => ({
              rowIndex: i,
              rowId: `${stagedId}:${i}`,
              classification: 'new',
              payload: {},
            })),
            duplicate: { byRef: [], byFingerprint: [] },
            rejected: [],
            spill: [],
            totals_minor: Math.round(
              fuelEntries.reduce((s, e) => s + Math.abs(Number(e.amount) || 0), 0) * 100,
            ),
            coverage_start: declared.coverageStart,
            coverage_end: declared.coverageEnd,
            data_start: bounds.min,
            data_end: bounds.max,
            saved_start: bounds.min,
            saved_end: bounds.max,
          });
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Failed to parse fuel statement';
        toast.error(msg);
      } finally {
        setBusy(false);
      }
    },
    [fuelCards, jaaImportOptions, selfServeCodes.size, sourceId, weekKey],
  );

  const onDrop = useCallback(
    (accepted: File[]) => {
      const file = accepted[0];
      if (file) void processFile(file);
    },
    [processFile],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'text/csv': ['.csv'],
      'application/vnd.ms-excel': ['.xls'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
    },
    maxFiles: 1,
    disabled: busy,
  });

  const coverageError = fileData
    ? statementCoverageError({
        coverageStart,
        coverageEnd,
        savedStart: preview?.saved_start || preview?.data_start,
        savedEnd: preview?.saved_end || preview?.data_end,
        weekKey,
        allowWide,
      })
    : null;

  const commit = async () => {
    if (!fileData || entries.length === 0) return;
    if (coverageError) {
      toast.error(coverageError);
      return;
    }
    setBusy(true);
    try {
      const { savedCount } = await commitFuelStatementImport({
        entries,
        fileName: fileData.name,
        sourceId,
        reconImportId: importId || undefined,
        weekKey,
        coverageStart,
        coverageEnd,
      });
      toast.success(`Imported ${savedCount} fuel fill(s)`);
      handleClose();
      onSuccess();
    } catch (e) {
      if (e instanceof ReconApiError) {
        toast.error(e.message);
      } else {
        toast.error(e instanceof Error ? e.message : 'Fuel import failed');
      }
    } finally {
      setBusy(false);
    }
  };

  const newCount = preview?.new?.length ?? entries.length;
  const spillCount = preview?.spill?.length ?? 0;
  const rejectedCount = preview?.rejected?.length ?? 0;
  const dupCount =
    (preview?.duplicate?.byRef?.length ?? 0) + (preview?.duplicate?.byFingerprint?.length ?? 0);

  return (
    <SettlePopup
      open={isOpen}
      onOpenChange={(o) => !o && handleClose()}
      title={sourceId === 'fuel_card_self' ? 'Own fuel card statement' : 'Roam fuel card statement'}
      description={`Week of ${weekKey.slice(0, 10)}. Rows outside this week are flagged as spill.`}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={handleClose} disabled={busy}>
            Cancel
          </button>
          {fileData ? (
            <button
              type="button"
              className={btn.primary}
              onClick={() => void commit()}
              disabled={busy || newCount === 0 || !!coverageError}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Commit import
            </button>
          ) : null}
        </>
      }
    >
      {!fileData ? (
        <div
          {...getRootProps()}
          className={cn(
            'flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-4 py-10 text-center transition-colors',
            isDragActive
              ? 'border-[#4f46e5] bg-[#eef2ff] dark:bg-indigo-950/40'
              : 'border-[#c7cde0] bg-[#fafbff] hover:border-[#4f46e5] dark:border-slate-700 dark:bg-slate-900/60',
          )}
        >
          <input {...getInputProps()} />
          <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]" aria-hidden>
            {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <UploadCloud className="h-6 w-6" />}
          </span>
          <p className="text-[16px] font-bold text-[#0b1026] dark:text-slate-100" style={headingFont}>
            Choose the fuel card statement
          </p>
          <p className="mt-1 text-[13px] text-[#475569] dark:text-slate-400">JAA StatementDetails or fuel CSV · or drop it here</p>
          <span className={cn(btn.secondary, 'mt-4')}>Choose file</span>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-2xl border border-[#e2e8f0] bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-900">
            <FileText className="h-5 w-5 shrink-0 text-[#4f46e5]" aria-hidden />
            <p className="min-w-0 truncate text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">{fileData.name}</p>
          </div>
          <p className="rounded-2xl border border-[#e2e8f0] bg-white px-4 py-3 text-[15px] text-[#0b1026] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
            {newCount} new · {dupCount} duplicate · {rejectedCount} rejected · {spillCount} outside week
          </p>
          <StatementCoverageFields
            coverageStart={coverageStart}
            coverageEnd={coverageEnd}
            dataStart={preview?.data_start}
            dataEnd={preview?.data_end}
            savedStart={preview?.saved_start || preview?.data_start}
            savedEnd={preview?.saved_end || preview?.data_end}
            weekKey={weekKey}
            allowWide={allowWide}
            onCoverageStart={setCoverageStart}
            onCoverageEnd={setCoverageEnd}
          />
        </div>
      )}
    </SettlePopup>
  );
}
