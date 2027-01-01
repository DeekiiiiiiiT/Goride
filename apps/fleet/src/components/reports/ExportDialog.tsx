/** Reports — Export dialog (Stitch Screen 9). Downloads a real PDF or CSV made by the server. */
import { useState } from 'react';
import { CheckCircle2, FileSpreadsheet, FileText, Loader2, TriangleAlert } from 'lucide-react';
import { periodTitle, rangeLabel, type ReportPeriod } from '@roam/finance-core';
import { downloadReport, type ReportStatus } from './reportsApi';
import { usePlan } from '../../plan/PlanContext';
import { tabsIn, type ReportTabKey } from './reportsContext';
import { Dialog, TickChip } from './Overlay';
import { cx, r } from './reportsUi';
import { wentOut } from '../../utils/saveFile';

export function ExportDialog({
  period,
  status,
  initialTab,
  scope,
  onClose,
}: {
  period: ReportPeriod;
  status: ReportStatus | undefined;
  initialTab: ReportTabKey;
  scope?: string;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<'pdf' | 'csv'>('pdf');
  const TABS = tabsIn(usePlan().has);
  const [tabs, setTabs] = useState<ReportTabKey[]>(
    initialTab === 'year' ? ['year'] : TABS.filter((t) => t.key !== 'year').map((t) => t.key),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const toggle = (k: ReportTabKey) => setTabs((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  async function go() {
    setBusy(true);
    setError('');
    setDone(false);
    try {
      setDone(wentOut(await downloadReport(period, format, TABS.map((t) => t.key).filter((k) => tabs.includes(k)), scope)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be made.');
    } finally {
      setBusy(false);
    }
  }

  const draft = status?.state === 'draft';
  return (
    <Dialog
      title="Export report"
      subtitle={`${periodTitle(period)} · ${rangeLabel(period.from, period.to)}`}
      onClose={onClose}
      testId="reports-export-dialog"
      footer={
        <>
          <button type="button" className={r.btn} onClick={onClose}>
            {done ? 'Close' : 'Cancel'}
          </button>
          <button type="button" className={r.btnPrimary} disabled={busy || !tabs.length} onClick={() => void go()}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            {busy ? 'Making the file…' : format === 'pdf' ? 'Download PDF' : 'Download CSV'}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        <div>
          <div className={cx(r.label, 'mb-2')}>File type</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                { k: 'pdf', title: 'PDF report', text: 'Looks like the screen. Good for printing and sharing.', icon: FileText },
                { k: 'csv', title: 'CSV spreadsheet', text: 'Every number, ready for Excel.', icon: FileSpreadsheet },
              ] as const
            ).map((o) => {
              const on = format === o.k;
              const Icon = o.icon;
              return (
                <button
                  key={o.k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFormat(o.k)}
                  className={cx(
                    'text-left rounded-2xl border p-4 min-h-[96px] transition-colors',
                    on
                      ? 'border-[#4f46e5] bg-[#e2dfff]/50 dark:bg-[#1e1b4b] dark:border-[#818cf8]'
                      : 'border-[#c7c4d8] bg-[#ffffff] hover:bg-[#f2f3ff] dark:bg-[#16161f] dark:border-[#2a2a35]',
                  )}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className={cx(r.label, 'inline-flex items-center gap-2')}>
                      <Icon className="w-4 h-4" /> {o.title}
                    </span>
                    {on ? <CheckCircle2 className="w-5 h-5 text-[#4f46e5]" /> : null}
                  </div>
                  <p className={cx(r.small, r.muted)}>{o.text}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className={cx(r.label, 'mb-2')}>What to include</div>
          <div className="flex flex-wrap gap-2">
            {TABS.map((t) => (
              <TickChip key={t.key} on={tabs.includes(t.key)} label={t.label} onClick={() => toggle(t.key)} />
            ))}
          </div>
          {!tabs.length ? <p className={cx(r.small, r.red, 'mt-2')}>Pick at least one part.</p> : null}
        </div>

        {draft ? (
          <div className="flex items-start gap-3 rounded-xl bg-[#fffbeb] border border-[#fde68a] p-4 dark:bg-[#2a1f06] dark:border-[#5c4210]">
            <TriangleAlert className={cx('w-5 h-5 shrink-0 mt-0.5', r.amber)} />
            <p className={r.body}>
              This period has {status!.openWeeks.length === 1 ? '1 week' : `${status!.openWeeks.length} weeks`} that{' '}
              {status!.openWeeks.length === 1 ? 'is' : 'are'} not closed yet. The file will be marked DRAFT.
            </p>
          </div>
        ) : null}

        {error ? (
          <p className={cx(r.body, r.red)} role="alert">
            {error}
          </p>
        ) : null}
        {done ? (
          <p className={cx(r.body, r.green)} role="status">
            Your file has downloaded.
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
