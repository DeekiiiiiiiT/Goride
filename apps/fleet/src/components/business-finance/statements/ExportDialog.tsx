/** Statements → Export (Stitch Screen 17): one PDF or CSV with the statements the owner picks. */
import { useState } from 'react';
import { Check, FileSpreadsheet, FileText } from 'lucide-react';
import { comparePeriod, dayLabel, periodTitle, rangeLabel, type ReportPeriod } from '@roam/finance-core';
import { cx, r } from '../../reports/reportsUi';
import { Dialog } from '../../reports/Overlay';
import { downloadStatements, type ExportCompare } from './statementsApi';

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
      await downloadStatements(period, format, compare, parts);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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
    { k: 'acct', title: "Accountant's pack", sub: 'Costs by category, pay per driver, cars, Not business lines' },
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
          <button type="button" className={r.btn} onClick={onClose}>Cancel</button>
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
              className={cx(r.card, 'w-full p-3 text-left min-h-[44px] flex items-center gap-3', on && 'border-[#4f46e5]')}
              data-testid={`statements-export-part-${s.k}`}
            >
              <span className={cx('w-5 h-5 rounded border inline-flex items-center justify-center shrink-0', on ? 'bg-[#4f46e5] border-[#4f46e5] text-white' : 'border-[#c7c4d8]')}>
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
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
            {compares.map((o) => (
              <button
                key={o.k}
                type="button"
                onClick={() => setCompare(o.k)}
                className={cx(r.card, 'p-3 text-left min-h-[44px]', compare === o.k && 'border-[#4f46e5] ring-2 ring-[#4f46e5]/30')}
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
