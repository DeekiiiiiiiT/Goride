/** Cash Flow → "Not matched to the bank" side panel (Stitch Screen 6): why Roam's cash and the bank differ. */
import { Landmark, Receipt } from 'lucide-react';
import { dayLabel, rangeLabel, type CashFlowStatement, type ReportPeriod } from '@roam/finance-core';
import { CardError, CardSkeleton, cx, jmd, r } from '../../reports/reportsUi';
import { SidePanel } from '../../reports/Overlay';
import { useCashFlowUnsorted } from './statementsApi';

function signed(v: number): string {
  return v < -0.005 ? `−${jmd(Math.abs(v))}` : `+${jmd(v)}`;
}

export function OffByPanel({ cf, period, onNavigate, onClose }: {
  cf: CashFlowStatement;
  period: ReportPeriod;
  onNavigate: (page: string) => void;
  onClose: () => void;
}) {
  const unsorted = useCashFlowUnsorted(period, cf.unsortedCount > 0);
  const openBank = () => { onClose(); onNavigate('fleet-financials'); };

  return (
    <SidePanel
      title="What is left to do"
      subtitle="Upload any missing statement, then keep each fleet line or mark it Not business."
      onClose={onClose}
      testId="cf-offby-panel"
      footer={
        <>
          <button type="button" className={r.btn} onClick={onClose}>Done</button>
          <button type="button" className={r.btnPrimary} onClick={openBank}>Open Bank &amp; Cards</button>
        </>
      }
    >
      {cf.missing.length ? (
        <section className="mb-5">
          <p className={r.label}>Bank statements missing</p>
          <ul className="mt-2 divide-y divide-[#e2e7ff] dark:divide-[#2a2a35]">
            {cf.missing.map((m) => (
              <li key={m.from} className="py-3 flex items-center gap-3">
                <span className={cx('w-9 h-9 rounded-full inline-flex items-center justify-center shrink-0', r.tone.amber)}><Landmark className="w-4 h-4" /></span>
                <span className={cx(r.body, 'flex-1')}>{rangeLabel(m.from, m.to)}</span>
                <button type="button" className={r.btn} onClick={openBank}>Upload</button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {(cf.untied || []).length ? (
        <section className="mb-5" data-testid="cf-offby-untied">
          <p className={r.label}>Statements that don't add up</p>
          <ul className="mt-2 divide-y divide-[#e2e7ff] dark:divide-[#2a2a35]">
            {(cf.untied || []).map((u) => (
              <li key={`${u.accountId}-${u.periodFrom}`} className="py-3 flex items-center gap-3">
                <span className={cx('w-9 h-9 rounded-full inline-flex items-center justify-center shrink-0', r.tone.amber)}><Landmark className="w-4 h-4" /></span>
                <span className="flex-1 min-w-0">
                  <span className={cx(r.body, 'block')}>{rangeLabel(u.periodFrom, u.periodTo)}</span>
                  <span className={cx(r.small, r.muted, 'block')}>Off by {signed(u.off)}: a line may be missing or in twice</span>
                </span>
                <button type="button" className={r.btn} onClick={openBank}>Check</button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className={r.label}>Bank lines not in your records</p>
      {cf.unsortedCount === 0 ? (
        <p className={cx(r.body, r.muted, 'mt-2')}>Every bank line in this period is sorted.</p>
      ) : unsorted.isLoading ? (
        <div className="mt-3"><CardSkeleton lines={3} /></div>
      ) : unsorted.isError || !unsorted.data ? (
        <div className="mt-3"><CardError error={unsorted.error} onRetry={() => void unsorted.refetch()} /></div>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-[#e2e7ff] dark:divide-[#2a2a35]" data-testid="cf-offby-lines">
            {unsorted.data.lines.map((l) => (
              <li key={l.id} className="py-3 flex items-center gap-3">
                <span className={cx('w-9 h-9 rounded-full inline-flex items-center justify-center shrink-0', r.tone.indigo)}><Receipt className="w-4 h-4" /></span>
                <span className="flex-1 min-w-0">
                  <span className={cx(r.body, 'block truncate')}>{l.text}</span>
                  <span className={cx(r.small, r.muted, 'block')}>{dayLabel(l.postedOn)}{l.suggested ? ' · Roam has a suggestion' : ''}</span>
                </span>
                <span className={cx(r.label, 'whitespace-nowrap tabular-nums', l.amount < 0 && r.red)}>{signed(l.amount)}</span>
                <button type="button" className={r.btn} onClick={openBank}>Review</button>
              </li>
            ))}
          </ul>
          {unsorted.data.more ? <p className={cx(r.small, r.muted, 'mt-2')}>Showing the first 50. See the rest in Bank &amp; Cards.</p> : null}
        </>
      )}

      <p className={cx(r.small, r.muted, 'mt-5 rounded-xl bg-[#f2f3ff] dark:bg-[#1f1f2a] p-3')}>
        Sort these in Bank &amp; Cards and upload any missing statement, and the gap closes.
      </p>
    </SidePanel>
  );
}
