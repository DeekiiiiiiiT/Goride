/** Statements → Balance Sheet (Stitch Screens 3 and 4). */
import { useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, ChevronRight, Landmark, ReceiptText, TrendingUp, Wallet } from 'lucide-react';
import { dayLabel, type BsLine, type BsReason } from '@roam/finance-core';
import { CardError, CardSkeleton, Chip, cx, jmd, r, StatTile } from './stLook';
import { SidePanel } from './stLook';
import { useBalanceSheet } from './statementsApi';
import { PhoneAlert, PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { PhoneRow, PhoneRowCard, PhoneRowGroup } from '../PhoneRow';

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
    <StatTile label={label} value={value} sub={sub} icon={icon} tone={tone} accent={accent} valueClass={tone === 'green' ? r.green : undefined} />
  );
}

function Line({ line, onOpen }: { line: BsLine; onOpen: (page: string) => void }) {
  const open = line.page ? () => onOpen(line.page as string) : undefined;
  return (
    <div
      className={cx('flex items-center gap-3 px-5 sm:px-6 py-3 border-t border-[#f0f2f8] dark:border-slate-800', open && 'cursor-pointer hover:bg-[#f8f9fe] dark:hover:bg-slate-800/60')}
      onClick={open}
      data-testid={`bs-line-${line.key}`}
    >
      <div className="min-w-0 flex-1">
        <p className={r.body}>{line.label}</p>
        {line.note ? <p className={cx(r.small, r.muted)}>{line.note}</p> : null}
      </div>
      <span className={cx(r.body, 'tabular-nums whitespace-nowrap', line.amount < -0.005 && r.red)}>{signed(line.amount)}</span>
      {open ? (
        <button type="button" className={cx(r.round, "-my-2")} aria-label={`Open ${line.label}`} onClick={(e) => { e.stopPropagation(); open(); }}>
          <ChevronRight className="w-4 h-4" aria-hidden />
        </button>
      ) : (
        <span className="w-11 shrink-0" aria-hidden />
      )}
    </div>
  );
}

function Band({ label, amount, big }: { label: string; amount: number; big?: boolean }) {
  return (
    <div className={cx('flex items-center justify-between gap-3 px-5 sm:px-6 border-t border-[#f0f2f8] dark:border-slate-800', big ? 'py-4 border-t-2' : 'py-3 bg-[#f5f6fe] dark:bg-slate-800/60')}>
      <span className={cx(big ? 'text-[16px] leading-[24px]' : r.body, 'font-semibold')}>{label}</span>
      <span className={cx(big ? 'text-[16px] leading-[24px]' : r.body, 'font-semibold tabular-nums pr-11', amount < -0.005 && r.red)}>{signed(amount)}</span>
    </div>
  );
}

function Heading({ title, right }: { title: string; right?: string }) {
  return (
    <div className="flex items-center justify-between px-5 sm:px-6 pt-5 pb-3">
      <h3 className={r.h3}>{title}</h3>
      {right ? <span className={cx(r.small, r.muted)}>{right}</span> : null}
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
  const onPhone = usePhoneFrame() !== null;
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

  if (onPhone) {
    const line = (l: BsLine) => (
      <PhoneRow
        key={l.key}
        testId={`bs-line-${l.key}`}
        title={l.label}
        sub={l.note}
        value={signed(l.amount)}
        valueClass={l.amount < -0.005 ? r.red : undefined}
        openLabel={`Open ${l.label}`}
        onOpen={l.page ? () => onNavigate(l.page as string) : undefined}
      />
    );
    const total = (label: string, amount: number) => <PhoneRow bold title={label} value={signed(amount)} valueClass={amount < -0.005 ? r.red : undefined} />;
    return (
      <section data-testid="statements-bs">
        <PhoneStats
          items={[
            { label: 'Owns', value: jmd(sheet.totalOwns) },
            { label: 'Owes', value: jmd(sheet.totalOwes) },
            { label: 'Your share', value: signed(sheet.totalShare), tone: sheet.totalShare < 0 ? 'bad' : 'good' },
            sheet.balanced
              ? { label: 'Check', value: 'Balanced', tone: 'good', testId: 'bs-balanced' }
              : { label: 'Not yet explained', value: signed(sheet.gap), tone: 'warn', testId: 'bs-gap' },
          ]}
        />
        <PhoneHelp>
          {sheet.balanced
            ? 'What you own equals what you owe plus your share.'
            : 'An amount not yet explained is usually a missing bank statement, a car with no price, or opening balances not entered.'}
        </PhoneHelp>
        {q.data.truncated ? (
          <PhoneAlert id="bs-truncated" tone="warning" title="Some bank lines are missing" body="Too many bank lines since your start date to read them all; some money in and out may be missing." />
        ) : null}
        <PhoneRowCard>
          <div className="px-4 py-3 text-[15px] font-bold text-[#0b1026]">As at {longDay(sheet.asAt)}</div>
          {!sheet.balanced ? (
            <PhoneRow bold title="Not yet explained" sub="See why" value={signed(sheet.gap)} valueClass={r.amber} openLabel="See why" onOpen={() => setWhy(true)} />
          ) : null}
          <PhoneRowGroup>What the business owns</PhoneRowGroup>
          {long.lines.map(line)}
          {total('Long-term', long.total)}
          {short.lines.map(line)}
          {total('Short-term', short.total)}
          {total('Total owned', sheet.totalOwns)}
          <PhoneRowGroup>What the business owes</PhoneRowGroup>
          {sheet.owes.lines.length ? sheet.owes.lines.map(line) : <PhoneRow title="Nothing owed" sub="Add any car loan in Set up." />}
          {total('Total owed', sheet.totalOwes)}
          <PhoneRowGroup>Your share</PhoneRowGroup>
          {sheet.share.lines.map(line)}
          {total('Your share', sheet.totalShare)}
          {total('Total owed + your share', sheet.balanced ? sheet.totalOwes + sheet.totalShare : sheet.totalOwes + sheet.totalShare + sheet.gap)}
        </PhoneRowCard>
        {why ? <ReasonsPanel reasons={sheet.reasons} gap={sheet.gap} onOpen={onNavigate} onClose={() => setWhy(false)} /> : null}
      </section>
    );
  }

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
        <Card label="What the business owes" value={jmd(sheet.totalOwes)} sub={owesSub.charAt(0).toUpperCase() + owesSub.slice(1)} icon={<ReceiptText className="w-4 h-4" />} tone="grey" accent="#94a3b8" />
        <Card label="Your share" value={signed(sheet.totalShare)} sub="Owns minus owes" icon={<TrendingUp className="w-4 h-4" />} tone="green" accent="#059669" />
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
            <p className={cx(r.small, r.muted, 'px-5 sm:px-6 py-3 border-t border-[#f0f2f8]')}>Nothing owed. Add any car loan in Set up.</p>
          )}
          <Band label="Total owed" amount={sheet.totalOwes} />
          <Heading title="Your share" />
          {sheet.share.lines.map((l) => <Line key={l.key} line={l} onOpen={onNavigate} />)}
          <Band label="Your share" amount={sheet.totalShare} />
          {!sheet.balanced ? (
            <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-3 border-t border-[#f0f2f8] bg-[#fffbeb] dark:bg-amber-950/30">
              <span className={cx(r.body, r.amber, 'font-semibold')}>Not yet explained</span>
              <span className={cx(r.body, r.amber, 'font-semibold tabular-nums pr-11')}>{signed(sheet.gap)}</span>
            </div>
          ) : null}
          <Band label="Total owed + your share" amount={sheet.balanced ? sheet.totalOwes + sheet.totalShare : sheet.totalOwes + sheet.totalShare + sheet.gap} big />
        </section>
      </div>

      {sheet.balanced ? (
        <div className="rounded-2xl border border-[#a7f3d0] bg-[#ecfdf5] px-4 py-3 dark:bg-emerald-950/30 dark:border-emerald-900" data-testid="bs-balanced">
          <p className={cx(r.body, r.green, 'flex items-center gap-2 font-medium')}>
            <CheckCircle2 className="w-4 h-4" /> Balanced · what you own equals what you owe plus your share.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 dark:bg-amber-950/30 dark:border-amber-900" data-testid="bs-gap">
          <p className={cx(r.body, r.amber, 'flex items-center gap-2')}>
            <Landmark className="w-4 h-4 shrink-0" />
            <span><strong>{signed(sheet.gap)} not yet explained.</strong> Usually a missing bank statement, a car with no price, or opening balances not entered.</span>
          </p>
          <button type="button" className={r.btn} onClick={() => setWhy(true)}>See why</button>
        </div>
      )}

      {q.data.truncated ? <p className={cx(r.small, r.amber)}>Too many bank lines since your start date to read them all; some money in and out may be missing.</p> : null}

      {why ? <ReasonsPanel reasons={sheet.reasons} gap={sheet.gap} onOpen={onNavigate} onClose={() => setWhy(false)} /> : null}
    </section>
  );
}
