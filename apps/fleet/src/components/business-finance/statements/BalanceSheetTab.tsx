/** Statements → Balance Sheet (Stitch Screens 3 and 4). */
import { useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, ChevronRight, Landmark, ReceiptText, TrendingUp, Wallet } from 'lucide-react';
import { dayLabel, type BsLine, type BsReason } from '@roam/finance-core';
import { CardError, CardSkeleton, Chip, cx, jmd, r } from '../../reports/reportsUi';
import { SidePanel } from '../../reports/Overlay';
import { useBalanceSheet } from './statementsApi';

function signed(v: number): string {
  return v < -0.005 ? `−${jmd(Math.abs(v))}` : jmd(v);
}

const longDay = (d: string) => `${dayLabel(d)} ${d.slice(0, 4)}`;

function Card({ label, value, sub, icon, tone, accent }: {
  label: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
  tone: 'indigo' | 'grey' | 'green';
  accent: string;
}) {
  return (
    <div className={cx(r.card, 'p-4 sm:p-5 border-t-4')} style={{ borderTopColor: accent }}>
      <div className="flex items-start justify-between gap-2">
        <p className={cx(r.label, r.muted)}>{label}</p>
        <span className={cx('w-9 h-9 rounded-full inline-flex items-center justify-center', r.tone[tone])}>{icon}</span>
      </div>
      <p className={cx(r.cardNumber, 'mt-3', tone === 'green' && r.green)}>{value}</p>
      <p className={cx(r.small, r.muted, 'mt-1')}>{sub}</p>
    </div>
  );
}

function Line({ line, onOpen }: { line: BsLine; onOpen: (page: string) => void }) {
  const open = line.page ? () => onOpen(line.page as string) : undefined;
  return (
    <div
      className={cx('flex items-center gap-3 px-5 sm:px-6 py-3 border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]', open && 'cursor-pointer hover:bg-[#f2f3ff] dark:hover:bg-[#1f1f2a]')}
      onClick={open}
      data-testid={`bs-line-${line.key}`}
    >
      <div className="min-w-0 flex-1">
        <p className={r.body}>{line.label}</p>
        {line.note ? <p className={cx(r.small, r.muted)}>{line.note}</p> : null}
      </div>
      <span className={cx(r.body, 'tabular-nums whitespace-nowrap', line.amount < -0.005 && r.red)}>{signed(line.amount)}</span>
      <span className="w-11 h-11 -my-2 inline-flex items-center justify-center shrink-0">
        {open ? <ChevronRight className={cx('w-4 h-4', r.muted)} aria-label={`Open ${line.label}`} /> : null}
      </span>
    </div>
  );
}

function Band({ label, amount, big }: { label: string; amount: number; big?: boolean }) {
  return (
    <div className={cx('flex items-center justify-between gap-3 px-5 sm:px-6 border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]', big ? 'py-4 border-t-2' : 'py-3 bg-[#f2f3ff] dark:bg-[#1f1f2a]')}>
      <span className={cx(big ? 'text-[16px] leading-[24px]' : r.body, 'font-semibold')}>{label}</span>
      <span className={cx(big ? 'text-[16px] leading-[24px]' : r.body, 'font-semibold tabular-nums pr-11', amount < -0.005 && r.red)}>{signed(amount)}</span>
    </div>
  );
}

function Heading({ title, right }: { title: string; right?: string }) {
  return (
    <div className="flex items-center justify-between px-5 sm:px-6 pt-5 pb-3">
      <span className={cx(r.xs, r.muted, 'uppercase tracking-[0.06em]')}>{title}</span>
      {right ? <span className={cx(r.xs, r.muted)}>{right}</span> : null}
    </div>
  );
}

function ReasonsPanel({ reasons, gap, onOpen, onClose }: { reasons: BsReason[]; gap: number; onOpen: (page: string) => void; onClose: () => void }) {
  return (
    <SidePanel
      title="Not yet explained"
      subtitle={`${signed(gap)} that Roam cannot place yet. It is never hidden or forced to balance.`}
      onClose={onClose}
      testId="bs-reasons-panel"
      footer={<button type="button" className={r.btnPrimary} onClick={onClose}>Done</button>}
    >
      <p className={cx(r.body, r.muted)}>These are the usual reasons. Fix the ones that are not ticked and the gap gets smaller.</p>
      <div className="mt-4 space-y-3">
        {reasons.map((x) => (
          <div key={x.key} className={cx(r.card, 'p-4 flex items-start gap-3')}>
            <span className={cx('w-8 h-8 rounded-full inline-flex items-center justify-center shrink-0', x.done ? r.tone.green : r.tone.amber)}>
              {x.done ? <Check className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className={r.label}>{x.text}</p>
              <p className={cx(r.small, r.muted)}>{x.sub}</p>
            </div>
            {!x.done ? (
              <button type="button" className={r.btn} onClick={() => { onClose(); onOpen(x.page); }}>{x.button}</button>
            ) : null}
          </div>
        ))}
      </div>
    </SidePanel>
  );
}

export function BalanceSheetTab({ asAt, onNavigate }: { asAt: string; onNavigate: (page: string) => void }) {
  const q = useBalanceSheet(asAt);
  const [why, setWhy] = useState(false);
  if (q.isLoading) {
    return (
      <section className={cx(r.card, 'p-6')}>
        <CardSkeleton lines={8} />
      </section>
    );
  }
  if (q.isError || !q.data) {
    return (
      <section className={cx(r.card, 'p-6')}>
        <CardError title="Balance Sheet" error={q.error} onRetry={() => void q.refetch()} />
      </section>
    );
  }
  const { sheet } = q.data;
  const shortDay = dayLabel(sheet.asAt).split(' ').slice(0, 3).join(' ');
  const [long, short] = sheet.owns;
  const owesSub = sheet.owes.lines.length ? sheet.owes.lines.map((l) => l.label.split(' · ')[0].toLowerCase()).filter((v, i, a) => a.indexOf(v) === i).join(', ') : 'Nothing owed';

  return (
    <section className="space-y-5" data-testid="statements-bs">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={r.h2}>Balance Sheet</h2>
          {sheet.balanced ? (
            <Chip tone="green"><Check className="w-3.5 h-3.5 inline -mt-0.5" /> Balanced</Chip>
          ) : (
            <Chip tone="amber">Not yet explained {signed(sheet.gap)}</Chip>
          )}
        </div>
        <p className={cx(r.body, r.muted)}>Statement of Financial Position · as at {longDay(sheet.asAt)}</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <Card label="What the business owns" value={jmd(sheet.totalOwns)} sub="Cars, cash and money due to you" icon={<Wallet className="w-4 h-4" />} tone="indigo" accent="#4f46e5" />
        <Card label="What the business owes" value={jmd(sheet.totalOwes)} sub={owesSub.charAt(0).toUpperCase() + owesSub.slice(1)} icon={<ReceiptText className="w-4 h-4" />} tone="grey" accent="#777587" />
        <Card label="Your share" value={signed(sheet.totalShare)} sub="Owns minus owes" icon={<TrendingUp className="w-4 h-4" />} tone="green" accent="#006c4a" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <section className={cx(r.card, 'overflow-hidden')}>
          <Heading title="What the business owns" right={shortDay} />
          {long.lines.map((l) => <Line key={l.key} line={l} onOpen={onNavigate} />)}
          <Band label="Long-term" amount={long.total} />
          {short.lines.map((l) => <Line key={l.key} line={l} onOpen={onNavigate} />)}
          <Band label="Short-term" amount={short.total} />
          <Band label="Total owned" amount={sheet.totalOwns} big />
        </section>

        <section className={cx(r.card, 'overflow-hidden')}>
          <Heading title="What the business owes" right={shortDay} />
          {sheet.owes.lines.length ? (
            sheet.owes.lines.map((l) => <Line key={l.key} line={l} onOpen={onNavigate} />)
          ) : (
            <p className={cx(r.small, r.muted, 'px-5 sm:px-6 py-3 border-t border-[#c7c4d8]/60')}>Nothing owed. Add any car loan in Set up.</p>
          )}
          <Band label="Total owed" amount={sheet.totalOwes} />
          <Heading title="Your share" />
          {sheet.share.lines.map((l) => <Line key={l.key} line={l} onOpen={onNavigate} />)}
          <Band label="Your share" amount={sheet.totalShare} />
          {!sheet.balanced ? (
            <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-3 border-t border-[#c7c4d8]/60 bg-[#fffbeb] dark:bg-[#3a2a0a]">
              <span className={cx(r.body, r.amber, 'font-semibold')}>Not yet explained</span>
              <span className={cx(r.body, r.amber, 'font-semibold tabular-nums pr-11')}>{signed(sheet.gap)}</span>
            </div>
          ) : null}
          <Band label="Total owed + your share" amount={sheet.balanced ? sheet.totalOwes + sheet.totalShare : sheet.totalOwes + sheet.totalShare + sheet.gap} big />
        </section>
      </div>

      {sheet.balanced ? (
        <div className="rounded-2xl border border-[#6ee7b7] bg-[#d1fae5] px-4 py-3 dark:bg-[#003d29] dark:border-[#065f46]" data-testid="bs-balanced">
          <p className={cx(r.body, r.green, 'flex items-center gap-2 font-medium')}>
            <CheckCircle2 className="w-4 h-4" /> Balanced · what you own equals what you owe plus your share.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 dark:bg-[#3a2a0a] dark:border-[#78350f]" data-testid="bs-gap">
          <p className={cx(r.body, r.amber, 'flex items-center gap-2')}>
            <Landmark className="w-4 h-4 shrink-0" />
            <span><strong>{signed(sheet.gap)} not yet explained.</strong> Usually a missing bank statement, a car with no price, or opening balances not entered.</span>
          </p>
          <button type="button" className={r.btn} onClick={() => setWhy(true)}>See why</button>
        </div>
      )}

      {q.data.truncated ? <p className={cx(r.small, r.amber)}>Too many bank lines since your start date to read them all; some money in and out may be missing.</p> : null}
      <p className={cx(r.small, r.muted)}>
        Not on this sheet yet: the gas card balance, parts in store, payouts on the way and bills paid ahead. They are part of what is not yet explained.
      </p>

      {why ? <ReasonsPanel reasons={sheet.reasons} gap={sheet.gap} onOpen={onNavigate} onClose={() => setWhy(false)} /> : null}
    </section>
  );
}
