/** Statements → Export (Stitch Screen 17): one PDF or CSV with the statements the owner picks. */
import { useState } from 'react';
import { Check, FileSpreadsheet, FileText } from 'lucide-react';
import { comparePeriod, dayLabel, periodTitle, rangeLabel, type ReportPeriod } from '@roam/finance-core';
import { cx, r } from './stLook';
import { Dialog } from './stLook';
import { failReason } from '../bfLook';

const opt = 'rounded-2xl border-[1.5px] border-[#e2e8f0] bg-white px-4 py-3 text-left min-h-[52px] transition-colors hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800';
const optOn = '!border-[#4f46e5] !bg-[#f5f6fe] dark:!bg-indigo-950/40';
import { downloadStatements, type ExportCompare } from './statementsApi';
import { wentOut } from '../../../utils/saveFile';

type Part = 'pl' | 'bs' | 'cf' | 'notes' | 'proj' | 'acct';

function lastYear(p: ReportPeriod): string {
  const y = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`;
  return rangeLabel(y(p.from), y(p.to));
}

export function ExportDialog({ period, today, onClose }: { period: ReportPeriod; today: string; onClose: () => void }) {
  const [format, setFormat] = useState<'pdf' | 'csv'>('pdf');
  const [compare, setCompare] = useState<ExportCompare>('before');
  const [parts, setParts] = useState<Part[]>(['pl', 'bs', 'cf', 'notes']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asAt = period.to > today ? today : period.to;
  const before = comparePeriod(period, today);
  const toggle = (k: Part) => setParts((xs) => (xs.includes(k) ? xs.filter((x) => x !== k) : [...xs, k]));
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      if (wentOut(await downloadStatements(period, format, compare, parts))) onClose();
    } catch (e) {
      setError(failReason(e) ?? 'The file could not be made. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };
  const statements: Array<{ k: Part; title: string; sub: string }> = [
    { k: 'pl', title: 'Profit & Loss', sub: periodTitle(period) },
    { k: 'bs', title: 'Balance Sheet', sub: `As at ${dayLabel(asAt)} ${asAt.slice(0, 4)}` },
    { k: 'cf', title: 'Cash Flow', sub: 'From your bank statements' },
    { k: 'notes', title: 'Notes', sub: 'What the numbers mean' },
    { k: 'proj', title: 'Projection (next 12 months)', sub: 'If the next 12 months are like the last 12 weeks' },
    { k: 'acct', title: "Accountant's pack", sub: 'Costs by category, pay per driver, cars' },
  ];
  const compares: Array<{ k: ExportCompare; title: string; sub: string }> = [
    { k: 'before', title: 'The period before', sub: periodTitle(before).replace(' so far', '') },
    { k: 'last_year', title: 'Same time last year', sub: lastYear(period) },
    { k: 'none', title: 'None', sub: 'Only this period' },
  ];
  const nothing = parts.length === 0;
  return (
    <Dialog
      title="Export statements"
      subtitle={`${periodTitle(period)} · ${rangeLabel(period.from, period.to)}`}
      onClose={onClose}
      width={560}
      testId="statements-export-dialog"
      footer={
        <>
          <button type="button" className={cx(r.btn, 'max-md:hidden')} onClick={onClose}>Cancel</button>
          <button type="button" className={r.btnPrimary} disabled={busy || nothing} onClick={() => void go()} data-testid="statements-export-go">
            {busy ? 'Making the file…' : `Download ${format.toUpperCase()}`}
          </button>
        </>
      }
    >
      <p className={r.label}>Which statements</p>
      <div className="mt-2 space-y-2">
        {statements.map((s) => {
          const on = parts.includes(s.k);
          return (
            <button
              key={s.k}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => toggle(s.k)}
              className={cx(opt, 'w-full flex items-center gap-3', on && optOn)}
              data-testid={`statements-export-part-${s.k}`}
            >
              <span className={cx('w-6 h-6 rounded-md border-[1.5px] inline-flex items-center justify-center shrink-0', on ? 'bg-[#4f46e5] border-[#4f46e5] text-white' : 'border-[#cbd5e1] bg-white dark:bg-slate-900')}>
                {on ? <Check className="w-3.5 h-3.5" /> : null}
              </span>
              <span>
                <span className={cx(r.label, 'block')}>{s.title}</span>
                <span className={cx(r.small, r.muted, 'block')}>{s.sub}</span>
              </span>
            </button>
          );
        })}
      </div>
      {nothing ? <p className={cx(r.small, r.amber, 'mt-2')}>Pick at least one statement.</p> : null}

      {parts.includes('pl') ? (
        <>
          <p className={cx(r.label, 'mt-5')}>Compare with</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mt-2" role="radiogroup" aria-label="Compare with">
            {compares.map((o) => (
              <button
                key={o.k}
                type="button"
                onClick={() => setCompare(o.k)}
                role="radio"
                aria-checked={compare === o.k}
                className={cx(opt, compare === o.k && optOn)}
                data-testid={`statements-export-compare-${o.k}`}
              >
                <span className={cx(r.label, 'block')}>{o.title}</span>
                <span className={cx(r.small, r.muted, 'block')}>{o.sub}</span>
              </button>
            ))}
          </div>
        </>
      ) : null}

      <p className={cx(r.label, 'mt-5')}>File type</p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-3 mt-2" role="radiogroup" aria-label="File type">
        {([
          { k: 'pdf', title: 'PDF', sub: 'To print or give your bank or accountant', icon: <FileText className="w-5 h-5" /> },
          { k: 'csv', title: 'CSV', sub: 'To open in Excel or Google Sheets', icon: <FileSpreadsheet className="w-5 h-5" /> },
        ] as const).map((o) => (
          <button
            key={o.k}
            type="button"
            onClick={() => setFormat(o.k)}
            role="radio"
            aria-checked={format === o.k}
            className={cx(opt, 'flex items-center gap-3', format === o.k && optOn)}
          >
            <span className={cx('w-9 h-9 rounded-full inline-flex items-center justify-center shrink-0', r.tone.indigo)}>{o.icon}</span>
            <span>
              <span className={cx(r.label, 'block')}>{o.title}</span>
              <span className={cx(r.small, r.muted, 'block')}>{o.sub}</span>
            </span>
          </button>
        ))}
      </div>
      {error ? <p role="alert" className={cx(r.small, r.red, 'mt-3')}>{error}</p> : null}
    </Dialog>
  );
}
