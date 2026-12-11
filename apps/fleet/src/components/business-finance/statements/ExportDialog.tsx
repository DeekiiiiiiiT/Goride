/** Statements → Export (Stitch Screen 17): one PDF or CSV with the Profit & Loss, Balance Sheet, Cash Flow and Notes. */
import { useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { dayLabel, periodTitle, rangeLabel, type ReportPeriod } from '@roam/finance-core';
import { cx, r } from '../../reports/reportsUi';
import { Dialog } from '../../reports/Overlay';
import { downloadStatements } from './statementsApi';

export function ExportDialog({ period, today, onClose }: { period: ReportPeriod; today: string; onClose: () => void }) {
  const [format, setFormat] = useState<'pdf' | 'csv'>('pdf');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asAt = period.to > today ? today : period.to;
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await downloadStatements(period, format);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Export statements"
      subtitle={`${periodTitle(period)} · ${rangeLabel(period.from, period.to)}`}
      onClose={onClose}
      width={560}
      testId="statements-export-dialog"
      footer={
        <>
          <button type="button" className={r.btn} onClick={onClose}>Cancel</button>
          <button type="button" className={r.btnPrimary} disabled={busy} onClick={() => void go()} data-testid="statements-export-go">
            {busy ? 'Making the file…' : `Download ${format.toUpperCase()}`}
          </button>
        </>
      }
    >
      <p className={r.label}>In the file</p>
      <ul className={cx(r.body, r.muted, 'mt-2 space-y-1 list-disc pl-5')}>
        <li>Profit &amp; Loss, compared with the period before</li>
        <li>Balance Sheet as at {dayLabel(asAt)} {asAt.slice(0, 4)}</li>
        <li>Cash Flow from your bank statements</li>
        <li>Notes</li>
      </ul>
      <p className={cx(r.label, 'mt-5')}>File type</p>
      <div className="grid grid-cols-2 gap-3 mt-2">
        {([
          { k: 'pdf', title: 'PDF', sub: 'To print or give your bank or accountant', icon: <FileText className="w-5 h-5" /> },
          { k: 'csv', title: 'CSV', sub: 'To open in Excel or Google Sheets', icon: <FileSpreadsheet className="w-5 h-5" /> },
        ] as const).map((o) => (
          <button
            key={o.k}
            type="button"
            onClick={() => setFormat(o.k)}
            className={cx(r.card, 'p-4 text-left min-h-[44px] flex gap-3', format === o.k && 'border-[#4f46e5] ring-2 ring-[#4f46e5]/30')}
          >
            <span className={cx('w-9 h-9 rounded-full inline-flex items-center justify-center shrink-0', r.tone.indigo)}>{o.icon}</span>
            <span>
              <span className={cx(r.label, 'block')}>{o.title}</span>
              <span className={cx(r.small, r.muted, 'block')}>{o.sub}</span>
            </span>
          </button>
        ))}
      </div>
      {error ? <p className={cx(r.small, r.red, 'mt-3')}>{error}</p> : null}
    </Dialog>
  );
}
