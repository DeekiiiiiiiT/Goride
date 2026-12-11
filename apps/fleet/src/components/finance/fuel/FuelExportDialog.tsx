/** Export fill-ups (Stitch fuel_export_dialog): every fill in the view, or just this page, with the table's columns. */
import React, { useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { toast } from 'sonner';
import type { FuelEntry } from '../../../types/fuel';
import { fuelService } from '../../../services/fuelService';
import { Dialog } from '../../reports/Overlay';
import { cx, num, r } from '../../reports/reportsUi';
import { Choice } from '../ledgerUi';
import type { FuelColumn } from './fuelTabModel';

const CAP = 10_000;
// The server returns at most 1,000 rows per call (max_rows), so ask for that.
const CHUNK = 1000;

function csvCell(v: string | number): string {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildFuelCsv(
  rows: FuelEntry[],
  columns: FuelColumn[],
  ctx: { driverName: (id?: string) => string; plate: (id?: string) => string },
): string {
  const head = columns.map((c) => csvCell(c.label)).join(',');
  const body = rows.map((e) => columns.map((c) => csvCell(c.csv(e, ctx))).join(','));
  return [head, ...body].join('\n');
}

export function FuelExportDialog({
  total,
  pageEntries,
  columns,
  filters,
  weekLabel,
  canChangeColumns,
  onChangeColumns,
  ctx,
  onClose,
}: {
  total: number;
  pageEntries: FuelEntry[];
  columns: FuelColumn[];
  filters: Record<string, string | undefined>;
  weekLabel: string;
  canChangeColumns: boolean;
  onChangeColumns: () => void;
  ctx: { driverName: (id?: string) => string; plate: (id?: string) => string };
  onClose: () => void;
}) {
  const [which, setWhich] = useState<'all' | 'page'>('all');
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState(0);
  const capped = total > CAP;

  async function download() {
    setBusy(true);
    try {
      let rows: FuelEntry[] = pageEntries;
      if (which === 'all') {
        rows = [];
        const want = Math.min(total, CAP);
        // Newest first, one page after another from the last fill seen (no deep OFFSET).
        let cursor: { cursorDate: string; cursorId: string } | null = null;
        while (rows.length < want) {
          const ask = Math.min(CHUNK, want - rows.length);
          const batch = await fuelService.getFuelEntries({
            ...(filters as Parameters<typeof fuelService.getFuelEntries>[0]),
            limit: ask,
            offset: 0,
            sortKey: 'date',
            sortDir: 'desc',
            ...(cursor || {}),
          });
          rows.push(...batch);
          setGot(rows.length);
          const last = batch[batch.length - 1];
          if (!last || batch.length < ask) break;
          cursor = { cursorDate: String(last.date).slice(0, 10), cursorId: String(last.id) };
        }
      }
      const csv = buildFuelCsv(rows, columns, ctx);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `fill-ups-${(filters.startDate || 'all')}-${(filters.endDate || '')}${which === 'page' ? '-page' : ''}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success(`Downloaded ${num(rows.length)} fill-ups`);
      onClose();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? `The download failed: ${e.message}` : 'The download failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Export fill-ups"
      subtitle={`${weekLabel} · current filters`}
      onClose={onClose}
      testId="fuel-export"
      footer={
        <>
          <button type="button" className={r.btn} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={r.btnPrimary} onClick={() => void download()} disabled={busy}>
            <Download className="w-4 h-4" /> {busy ? (which === 'all' ? `Getting fill-ups… ${num(got)}` : 'Getting the file…') : 'Download CSV'}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        <div>
          <p className={cx(r.label, r.muted, 'mb-2')}>Which fill-ups</p>
          <div className="space-y-3" role="radiogroup" aria-label="Which fill-ups">
            <Choice
              on={which === 'all'}
              title={capped ? `The first ${num(CAP)} of ${num(total)} fill-ups in this view` : `All ${num(total)} fill-ups in this view`}
              sub={capped ? 'One file holds up to 10,000 fill-ups. Pick a shorter week for the rest.' : 'Every page, with the filters you have on.'}
              onClick={() => setWhich('all')}
            />
            <Choice
              on={which === 'page'}
              title={`Only this page (${num(pageEntries.length)} fill-ups)`}
              sub="Just the rows you can see now."
              onClick={() => setWhich('page')}
            />
          </div>
        </div>
        <div>
          <p className={cx(r.label, r.muted, 'mb-2')}>Columns</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={r.body}>The {num(columns.length)} columns you show in the table</p>
            {canChangeColumns ? (
              <button type="button" className={r.btn} onClick={onChangeColumns}>
                Change columns
              </button>
            ) : null}
          </div>
        </div>
        <div>
          <p className={cx(r.label, r.muted, 'mb-2')}>File</p>
          <span className={cx('inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-[#f2f3ff] border border-[#c7c4d8]/60 dark:bg-[#1f1f2a] dark:border-[#2a2a35]', r.small)}>
            <FileText className="w-4 h-4" aria-hidden="true" /> CSV · opens in Excel or Google Sheets
          </span>
        </div>
      </div>
    </Dialog>
  );
}
