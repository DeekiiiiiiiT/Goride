/** One Export window (Stitch "Export dialog"): every trip in the view, or just this page. */
import React, { useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { toast } from 'sonner';
import {
  api as ledgerApi,
  buildTripCsv,
  tripCsvFilename,
  type TripFilterParams,
} from '@roam/platform-ops-ui';
import type { Trip } from '../../../types/data';
import { Dialog } from '../../reports/Overlay';
import { cx, num, r } from '../../reports/reportsUi';
import { jamaicaDay, type TripColumn } from './tripsTabModel';
import { saveFile, wentOut } from '../../../utils/saveFile';

const CAP = 10_000;
const CHUNK = 1000;

function Choice({
  on,
  title,
  sub,
  onClick,
}: {
  on: boolean;
  title: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cx(
        'w-full flex items-start gap-3 text-left rounded-2xl border p-4 transition-colors',
        on
          ? 'border-[#4f46e5] bg-[#f2f3ff] dark:border-[#818cf8] dark:bg-[#1e1b4b]/50'
          : 'border-[#c7c4d8] bg-[#ffffff] hover:bg-[#f2f3ff] dark:border-[#2a2a35] dark:bg-[#16161f]',
      )}
    >
      <span
        className={cx(
          'mt-0.5 w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center',
          on ? 'border-[#4f46e5] dark:border-[#818cf8]' : 'border-[#c7c4d8] dark:border-[#2a2a35]',
        )}
      >
        {on ? <span className="w-2.5 h-2.5 rounded-full bg-[#4f46e5] dark:bg-[#818cf8]" /> : null}
      </span>
      <span>
        <span className={cx(r.label, 'block')}>{title}</span>
        <span className={cx(r.small, r.muted, 'block mt-0.5')}>{sub}</span>
      </span>
    </button>
  );
}

export function TripsExportDialog({
  total,
  pageTrips,
  columns,
  filters,
  weekLabel,
  canChangeColumns,
  onChangeColumns,
  onClose,
  plateFor,
}: {
  total: number;
  pageTrips: Trip[];
  columns: TripColumn[];
  filters: TripFilterParams;
  weekLabel: string;
  canChangeColumns: boolean;
  onChangeColumns: () => void;
  onClose: () => void;
  /** The car column shows the plate, not the car's id. */
  plateFor: (t: Trip) => string;
}) {
  const [which, setWhich] = useState<'all' | 'page'>('all');
  const [busy, setBusy] = useState(false);
  const [got, setGot] = useState(0);
  const capped = total > CAP;

  async function download() {
    setBusy(true);
    try {
      let rows: Trip[] = pageTrips;
      if (which === 'all') {
        // Same filters as the table, fetched in pages so the file has the table's columns.
        rows = [];
        const want = Math.min(total, CAP);
        // Newest first, one page after another from the last trip seen (no deep OFFSET).
        let cursor: { cursorDate: string; cursorId: string } | null = null;
        while (rows.length < want) {
          const res = await ledgerApi.getTripsFiltered({
            ...filters,
            limit: Math.min(CHUNK, want - rows.length),
            // The trip facts path pages by offset; the old path prefers the cursor.
            offset: rows.length,
            sortKey: 'date',
            sortDir: 'desc',
            ...(cursor || {}),
          } as TripFilterParams);
          const batch = (res?.data || []) as Trip[];
          rows.push(...batch);
          setGot(rows.length);
          const last = batch[batch.length - 1];
          if (!last || batch.length < Math.min(CHUNK, want - (rows.length - batch.length))) break;
          cursor = { cursorDate: jamaicaDay(last.date), cursorId: String(last.id) };
        }
      }
      const forFile = rows.map((t) => ({ ...t, vehicleId: plateFor(t) || t.vehicleId }));
      const csv = buildTripCsv(forFile as never, columns as never);
      const out = await saveFile(tripCsvFilename(which === 'all' ? 'filtered' : 'page'), csv);
      if (!wentOut(out)) return;
      toast.success(`${out === 'shared' ? 'Shared' : 'Downloaded'} ${num(rows.length)} trips`);
      onClose();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? `The download failed: ${e.message}` : 'The download failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Export trips"
      subtitle={`${weekLabel} · current filters`}
      onClose={onClose}
      testId="trips-export"
      footer={
        <>
          <button type="button" className={r.btn} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={r.btnPrimary} onClick={() => void download()} disabled={busy}>
            <Download className="w-4 h-4" /> {busy ? (which === 'all' ? `Getting trips… ${num(got)}` : 'Getting the file…') : 'Download CSV'}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        <div>
          <p className={cx(r.label, r.muted, 'mb-2')}>Which trips</p>
          <div className="space-y-3" role="radiogroup" aria-label="Which trips">
            <Choice
              on={which === 'all'}
              title={capped ? `The first ${num(CAP)} of ${num(total)} trips in this view` : `All ${num(total)} trips in this view`}
              sub={capped ? 'One file holds up to 10,000 trips. Pick a shorter week for the rest.' : 'Every page, with the filters you have on.'}
              onClick={() => setWhich('all')}
            />
            <Choice
              on={which === 'page'}
              title={`Only this page (${num(pageTrips.length)} trips)`}
              sub="Just the rows you can see now."
              onClick={() => setWhich('page')}
            />
          </div>
        </div>
        <div>
          <p className={cx(r.label, r.muted, 'mb-2')}>Columns</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={r.body}>
              The {num(columns.length)} columns you show in the table
            </p>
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
